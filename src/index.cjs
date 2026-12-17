'use strict';
/**
 * VideoFlowEngine SDK for Node.js. Zero dependencies; needs Node 18 or newer (built-in fetch).
 * Server-side only: your API key must never reach a browser.
 */
const fs = require('node:fs');
const path = require('node:path');
const { Readable } = require('node:stream');

const DEFAULT_BASE_URL = 'https://api.videoflowengine.com';
const REFRESH_MARGIN_MS = 60 * 1000;      // ask for a new playback link a minute before the old one expires
const PLAIN_URL_CACHE_MS = 5 * 60 * 1000; // an unprotected address does not expire; re-read it now and then anyway
const MAX_INT = 2147483647;               // video ids are 32-bit integers on the server

class VideoFlowEngineError extends Error {
    constructor(message, { status = 0, code = 'error', body = null } = {}) {
        super(message);
        this.name = 'VideoFlowEngineError';
        this.status = status;   // HTTP status, 0 when no response arrived
        this.code = code;       // stable machine word, e.g. 'no_credits', 'video_not_ready'
        this.body = body;
    }
}
class VideoFailedError extends VideoFlowEngineError {
    constructor(id, reason) {
        super(`Video ${id} failed to encode${reason ? ': ' + reason : ''}`, { code: 'video_failed' });
        this.name = 'VideoFailedError'; this.videoId = id; this.reason = reason || null;
    }
}
class WaitTimeoutError extends VideoFlowEngineError {
    constructor(id, ms) {
        super(`Video ${id} was not ready after ${Math.round(ms / 1000)} s`, { code: 'wait_timeout' });
        this.name = 'WaitTimeoutError'; this.videoId = id;
    }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = (params) => {
    const p = Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null);
    return p.length ? '?' + new URLSearchParams(p.map(([k, v]) => [k, String(v)])).toString() : '';
};
const videoIdOf = (id) => {
    const n = Number(id);
    if (!Number.isInteger(n) || n < 1 || n > MAX_INT) throw new VideoFlowEngineError('A video id is a whole number from 1 to 2147483647', { code: 'invalid_request' });
    return n;
};
const newVideoId = () => 100000000 + Math.floor(Math.random() * (MAX_INT - 100000000));   // random, so two servers cannot collide by counting

function checkBaseUrl(raw) {
    let u;
    try { u = new URL(raw); } catch (e) { throw new VideoFlowEngineError('baseUrl is not a valid address', { code: 'invalid_request' }); }
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    if (u.protocol !== 'https:' && !(local && u.protocol === 'http:')) {
        throw new VideoFlowEngineError('baseUrl must use https, so your API key is never sent in the clear', { code: 'invalid_request' });
    }
    return u.origin;
}

class VideoFlowEngine {
    /**
     * @param {object} [options]
     * @param {string} [options.apiKey]  defaults to process.env.VIDEOFLOWENGINE_API_KEY
     * @param {string} [options.baseUrl]
     * @param {number} [options.timeoutMs]  per request, default 30000
     * @param {number} [options.maxRetries] extra tries for reads after a network error, 429 or 5xx; default 2
     * @param {Function} [options.fetch]  custom fetch (tests, proxies)
     * @param {boolean} [options.dangerouslyAllowBrowser]  the key is a secret: only set this if you know it is not a real one
     */
    constructor(options = {}) {
        const apiKey = options.apiKey || (typeof process !== 'undefined' && process.env && process.env.VIDEOFLOWENGINE_API_KEY);
        if (!apiKey || typeof apiKey !== 'string') throw new VideoFlowEngineError('Missing API key. Pass { apiKey } or set VIDEOFLOWENGINE_API_KEY.', { code: 'missing_api_key' });
        if (typeof window !== 'undefined' && !options.dangerouslyAllowBrowser) {
            throw new VideoFlowEngineError('This SDK is for servers. An API key placed in browser code is visible to everyone who opens the page.', { code: 'invalid_request' });
        }
        Object.defineProperty(this, '_key', { value: apiKey, enumerable: false });   // not printed by console.log or JSON.stringify
        this.baseUrl = checkBaseUrl(options.baseUrl || DEFAULT_BASE_URL);
        this.timeoutMs = options.timeoutMs || 30000;
        this.maxRetries = options.maxRetries === undefined ? 2 : options.maxRetries;
        this._fetch = options.fetch || globalThis.fetch;
        if (typeof this._fetch !== 'function') throw new VideoFlowEngineError('This SDK needs Node 18 or newer (built-in fetch).', { code: 'invalid_request' });
        this._links = new Map();   // video id -> { url, protected, expiresAt }

        this.protection = {
            get: () => this._request('GET', '/protection'),
            update: (settings) => this._request('POST', '/protection', settings || {}),
        };
        this.analytics = {
            overview: (opts = {}) => this._request('GET', '/analytics/overview' + q({ days: opts.days })),
            video: async (id) => this._request('GET', `/analytics/video/${videoIdOf(id)}`),
        };
    }

    toJSON() { return { baseUrl: this.baseUrl }; }

    async _request(method, route, body) {
        const url = this.baseUrl + '/api/v1' + route;
        const canRetry = method === 'GET';
        for (let attempt = 0; ; attempt++) {
            let res;
            try {
                res = await this._fetch(url, {
                    method,
                    headers: { 'X-API-Key': this._key, 'Accept': 'application/json', ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
                    body: body !== undefined ? JSON.stringify(body) : undefined,
                    redirect: 'error',   // never follow a redirect with the key attached
                    signal: AbortSignal.timeout(this.timeoutMs),
                });
            } catch (e) {
                if (canRetry && attempt < this.maxRetries) { await sleep(300 * 2 ** attempt); continue; }
                throw new VideoFlowEngineError(`Could not reach VideoFlowEngine: ${e && e.name === 'TimeoutError' ? 'timed out' : (e && e.message) || 'network error'}`, { code: 'network_error' });
            }
            if (canRetry && (res.status === 429 || res.status >= 500) && attempt < this.maxRetries) {
                const wait = Number(res.headers.get('retry-after')) * 1000;
                await sleep(Math.min(Number.isFinite(wait) && wait > 0 ? wait : 300 * 2 ** attempt, 10000));
                continue;
            }
            let data = null;
            try { data = await res.json(); } catch (e) { /* empty or not JSON */ }
            if (!res.ok) {
                const text = data && (data.message || data.error);
                throw new VideoFlowEngineError(text || `Request failed with status ${res.status}`, { status: res.status, code: (data && data.code) || 'error', body: data });
            }
            return data;
        }
    }

    /** Your encoding minutes left. @returns {Promise<{credits_minutes:number}>} */
    credits() { return this._request('GET', '/credits'); }
    creditsHistory() { return this._request('GET', '/credits/history'); }

    /** @param {{limit?:number, offset?:number}} [opts] */
    list(opts = {}) { return this._request('GET', '/videos' + q({ limit: opts.limit, offset: opts.offset })); }
    async get(id) { return this._request('GET', `/video/${videoIdOf(id)}`); }
    async delete(id) { const n = videoIdOf(id); this._links.delete(n); return this._request('DELETE', `/video/${n}`); }

    /**
     * Upload a file and start encoding. `source` is a file path, Buffer, Uint8Array or Blob.
     * Returns once encoding is queued; use waitUntilReady(id) to wait for the result.
     * @returns {Promise<{id:number, status:string}>}
     */
    async upload(source, opts = {}) {
        const { body, size, name } = await openSource(source, opts.filename);
        const id = opts.id === undefined ? newVideoId() : videoIdOf(opts.id);
        const slot = await this._request('POST', '/upload-url', { video_id: id, filename: name });
        if (slot.max_file_size_mb && size > slot.max_file_size_mb * 1024 * 1024) {
            throw new VideoFlowEngineError(`File is ${(size / 1048576).toFixed(1)} MB; the limit is ${slot.max_file_size_mb} MB`, { code: 'file_too_large' });
        }
        let put;
        try {
            put = await this._fetch(slot.upload_url, {   // a signed address on the storage host: the API key is not sent here
                method: 'PUT', body, duplex: 'half', redirect: 'error',
                headers: { 'Content-Length': String(size), 'Content-Type': 'application/octet-stream' },
            });
        } catch (e) {
            throw new VideoFlowEngineError(`Upload failed: ${(e && e.message) || 'network error'}`, { code: 'upload_failed' });
        }
        if (!put.ok) throw new VideoFlowEngineError(`Upload failed with status ${put.status}`, { status: put.status, code: 'upload_failed' });
        const done = await this._request('POST', '/upload-complete', {
            video_id: id, file_key: slot.file_key, file_size_mb: Math.round((size / 1048576) * 100) / 100, ...(opts.title ? { title: opts.title } : {}),
        });
        return { id, status: done.status || 'queued' };
    }

    /** Encode a video from a public link instead of uploading it. @returns {Promise<{id:number, status:string}>} */
    async importUrl(url, opts = {}) {
        const id = opts.id === undefined ? newVideoId() : videoIdOf(opts.id);
        const r = await this._request('POST', '/import-url', { video_id: id, url, ...(opts.title ? { title: opts.title } : {}) });
        return { id, status: r.status || 'queued' };
    }

    /**
     * Poll until the video is ready. Throws VideoFailedError if encoding failed, WaitTimeoutError if it took too long.
     * @param {number} id
     * @param {{timeoutMs?:number, intervalMs?:number, onProgress?:(video:object)=>void}} [opts]
     */
    async waitUntilReady(id, opts = {}) {
        const n = videoIdOf(id);
        const timeoutMs = opts.timeoutMs || 30 * 60 * 1000, intervalMs = opts.intervalMs || 5000;
        const end = Date.now() + timeoutMs;
        for (;;) {
            const v = await this.get(n);
            if (opts.onProgress) opts.onProgress(v);
            if (v.status === 'ready') return v;
            if (v.status === 'failed') throw new VideoFailedError(n, v.fail_reason);
            if (Date.now() + intervalMs > end) throw new WaitTimeoutError(n, timeoutMs);
            await sleep(intervalMs);
        }
    }

    /**
     * The address a player should load for this video. With protection on it is a signed link, cached until a minute
     * before it expires, so calling this for every page view costs one request per link, not one per view.
     * @returns {Promise<{url:string, protected:boolean, expiresAt:Date|null}>}
     */
    async playback(id) {
        const n = videoIdOf(id);
        const hit = this._links.get(n);
        if (hit && hit.until > Date.now()) return { url: hit.url, protected: hit.protected, expiresAt: hit.expiresAt };
        const r = await this._request('POST', `/video/${n}/token`, {});
        const expiresAt = r.protected && r.expires_in ? new Date(Date.now() + r.expires_in * 1000) : null;
        const until = expiresAt ? expiresAt.getTime() - REFRESH_MARGIN_MS : Date.now() + PLAIN_URL_CACHE_MS;
        this._links.set(n, { url: r.url, protected: !!r.protected, expiresAt, until });
        if (this._links.size > 5000) this._links.delete(this._links.keys().next().value);
        return { url: r.url, protected: !!r.protected, expiresAt };
    }
    /** Shortcut for playback(id).url. */
    async playbackUrl(id) { return (await this.playback(id)).url; }
}

async function openSource(source, filename) {
    if (typeof source === 'string') {
        const st = await fs.promises.stat(source).catch(() => null);
        if (!st || !st.isFile()) throw new VideoFlowEngineError(`File not found: ${path.basename(source)}`, { code: 'invalid_request' });
        return { body: Readable.toWeb(fs.createReadStream(source)), size: st.size, name: filename || path.basename(source) };
    }
    if (source instanceof Uint8Array) return { body: source, size: source.byteLength, name: filename || 'video.mp4' };
    if (typeof Blob !== 'undefined' && source instanceof Blob) return { body: source, size: source.size, name: filename || source.name || 'video.mp4' };
    throw new VideoFlowEngineError('upload() takes a file path, a Buffer, a Uint8Array or a Blob', { code: 'invalid_request' });
}

module.exports = { VideoFlowEngine, VideoFlowEngineError, VideoFailedError, WaitTimeoutError };
