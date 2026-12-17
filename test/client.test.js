'use strict';
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { VideoFlowEngine, VideoFlowEngineError, VideoFailedError, WaitTimeoutError } = require('../src/index.cjs');

const KEY = 'vfhls_' + 'a'.repeat(48);

// A small stand-in for the API and the storage host. `calls` records what the SDK sent.
function mock(handler) {
    const calls = [];
    const server = http.createServer((req, res) => {
        const chunks = [];
        req.on('data', (c) => chunks.push(c));
        req.on('end', () => {
            const raw = Buffer.concat(chunks);
            const call = { method: req.method, url: req.url, headers: req.headers, raw, body: raw.length && (req.headers['content-type'] || '').includes('json') ? JSON.parse(raw) : null };
            calls.push(call);
            const out = handler(call, calls.length) || [404, { error: 'Not found', code: 'not_found' }];
            res.writeHead(out[0], { 'Content-Type': 'application/json', ...(out[2] || {}) });
            res.end(JSON.stringify(out[1]));
        });
    });
    return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, calls, base: 'http://127.0.0.1:' + server.address().port, close: () => { server.close(); server.closeAllConnections(); } })));
}
const client = (m, extra = {}) => new VideoFlowEngine({ apiKey: KEY, baseUrl: m.base, ...extra });

test('constructor: needs a key, https (or localhost), and does not leak the key', async () => {
    assert.throws(() => new VideoFlowEngine({}), (e) => e.code === 'missing_api_key');
    assert.throws(() => new VideoFlowEngine({ apiKey: KEY, baseUrl: 'http://api.example.com' }), (e) => e.code === 'invalid_request');
    new VideoFlowEngine({ apiKey: KEY, baseUrl: 'http://localhost:3000' });
    const c = new VideoFlowEngine({ apiKey: KEY });
    assert(!JSON.stringify(c).includes(KEY));
    assert(!require('node:util').inspect(c).includes(KEY));
    process.env.VIDEOFLOWENGINE_API_KEY = KEY;
    new VideoFlowEngine({});
    delete process.env.VIDEOFLOWENGINE_API_KEY;
});

test('requests carry the key and use the /api/v1 address; errors expose status and the stable code', async () => {
    const m = await mock((c) => c.url === '/api/v1/credits' ? [200, { credits_minutes: 28 }] : [401, { error: 'Invalid or revoked API key.', code: 'invalid_api_key' }]);
    const c = client(m);
    assert.deepStrictEqual(await c.credits(), { credits_minutes: 28 });
    assert.strictEqual(m.calls[0].headers['x-api-key'], KEY);
    await assert.rejects(c.get(5), (e) => e instanceof VideoFlowEngineError && e.status === 401 && e.code === 'invalid_api_key' && !e.message.includes(KEY));
    await assert.rejects(c.get('abc'), (e) => e.code === 'invalid_request');
    m.close();
});

test('reads retry after a 5xx; writes do not', async () => {
    let n = 0;
    const m = await mock((c) => {
        if (c.url.startsWith('/api/v1/videos')) return ++n < 3 ? [503, { error: 'busy', code: 'server_error' }, { 'Retry-After': '0' }] : [200, { total: 0, videos: [] }];
        if (c.url === '/api/v1/import-url') return [500, { error: 'boom', code: 'server_error' }];
    });
    const c = client(m);
    assert.deepStrictEqual(await c.list({ limit: 5 }), { total: 0, videos: [] });
    assert.strictEqual(n, 3);
    assert(m.calls[0].url.includes('limit=5'));
    await assert.rejects(c.importUrl('https://example.com/a.mp4'), (e) => e.status === 500);
    assert.strictEqual(m.calls.filter((x) => x.url === '/api/v1/import-url').length, 1, 'a write is never repeated by the SDK');
    m.close();
});

test('upload: asks for a slot, PUTs the bytes without the API key, then completes with size and title', async () => {
    const file = path.join(os.tmpdir(), 'vfe-sdk-test-' + process.pid + '.mp4');
    const data = Buffer.alloc(300000, 7);
    fs.writeFileSync(file, data);
    let base;
    const m = await mock((c) => {
        if (c.url === '/api/v1/upload-url') return [200, { success: true, upload_url: base + '/bucket/put?sig=1', file_key: 'p1/originals/' + c.body.video_id + '/original.mp4', max_file_size_mb: 50 }];
        if (c.url.startsWith('/bucket/put')) return [200, {}];
        if (c.url === '/api/v1/upload-complete') return [200, { success: true, video_id: c.body.video_id, status: 'queued' }];
    });
    base = m.base;
    try {
        for (const source of [file, data, new Blob([data])]) {
            m.calls.length = 0;
            const r = await client(m).upload(source, { title: 'Intro', filename: 'intro.mp4' });
            assert(Number.isInteger(r.id) && r.id > 0 && r.id <= 2147483647); assert.strictEqual(r.status, 'queued');
            const [slot, put, done] = m.calls;
            assert.strictEqual(slot.body.filename, 'intro.mp4');
            assert.strictEqual(put.method, 'PUT'); assert.strictEqual(put.raw.length, data.length); assert(put.raw.equals(data));
            assert.strictEqual(put.headers['x-api-key'], undefined, 'the key is not sent to the storage host');
            assert.strictEqual(done.body.video_id, r.id); assert.strictEqual(done.body.title, 'Intro');
            assert.strictEqual(done.body.file_key, slot.body && 'p1/originals/' + r.id + '/original.mp4');
            assert.strictEqual(done.body.file_size_mb, 0.29);
        }
        m.calls.length = 0;
        await client(m).upload(file);
        assert.strictEqual(m.calls[0].body.filename, path.basename(file), 'a path supplies its own file name');
        await assert.rejects(client(m).upload('/no/such/file.mp4'), (e) => e.code === 'invalid_request' && !e.message.includes('/no/such'));
        await assert.rejects(client(m).upload(12345), (e) => e.code === 'invalid_request');
    } finally { fs.unlinkSync(file); m.close(); }
});

test('upload: a refused slot, a failed PUT and an oversized file stop before completing', async () => {
    let mode = 'full', base;
    const m = await mock((c) => {
        if (c.url === '/api/v1/upload-url') return mode === 'full' ? [403, { error: 'Storage limit exceeded.', code: 'storage_limit' }] : [200, { upload_url: base + '/put', file_key: 'p/originals/1/original.mp4', max_file_size_mb: mode === 'small' ? 0.0001 : 50 }];
        if (c.url === '/put') return [403, {}];
        if (c.url === '/api/v1/upload-complete') return [200, {}];
    });
    base = m.base;
    const c = client(m), buf = Buffer.alloc(5000);
    await assert.rejects(c.upload(buf), (e) => e.code === 'storage_limit');
    mode = 'ok';
    await assert.rejects(c.upload(buf), (e) => e.code === 'upload_failed' && e.status === 403);
    mode = 'small';
    await assert.rejects(c.upload(buf), (e) => e.code === 'file_too_large');
    assert(!m.calls.some((x) => x.url === '/api/v1/upload-complete'), 'never completes a failed upload');
    m.close();
});

test('importUrl sends the link and an id', async () => {
    const m = await mock((c) => c.url === '/api/v1/import-url' ? [200, { success: true, status: 'queued' }] : null);
    const r = await client(m).importUrl('https://example.com/a.mp4', { title: 'T', id: 42 });
    assert.deepStrictEqual(r, { id: 42, status: 'queued' });
    assert.deepStrictEqual(m.calls[0].body, { video_id: 42, url: 'https://example.com/a.mp4', title: 'T' });
    m.close();
});

test('waitUntilReady: returns when ready, throws on failure and on timeout, reports progress', async () => {
    let n = 0;
    const m = await mock((c) => {
        const id = c.url.split('/').pop();
        if (id === '1') return [200, { video_id: 1, status: ++n < 3 ? 'processing' : 'ready', progress: n * 40, hls_url: 'https://cdn/x.m3u8' }];
        if (id === '2') return [200, { video_id: 2, status: 'failed', fail_reason: 'Video too long' }];
        if (id === '3') return [200, { video_id: 3, status: 'processing' }];
    });
    const c = client(m), seen = [];
    const v = await c.waitUntilReady(1, { intervalMs: 5, onProgress: (x) => seen.push(x.progress) });
    assert.strictEqual(v.status, 'ready'); assert.deepStrictEqual(seen, [40, 80, 120]);
    await assert.rejects(c.waitUntilReady(2, { intervalMs: 5 }), (e) => e instanceof VideoFailedError && e.reason === 'Video too long' && e.code === 'video_failed');
    await assert.rejects(c.waitUntilReady(3, { intervalMs: 5, timeoutMs: 30 }), (e) => e instanceof WaitTimeoutError);
    m.close();
});

test('playback: a protected link is reused until a minute before it expires, then renewed; an open address is cached briefly', async () => {
    let n = 0;
    const m = await mock((c) => {
        const id = Number(c.url.split('/')[4]);
        if (id === 7) return [200, { success: true, protected: true, url: `https://cdn/t/tok${++n}/p/processed/7/index.m3u8`, expires_in: 120 }];
        if (id === 8) return [200, { success: true, protected: false, url: 'https://cdn/p/processed/8/index.m3u8' }];
        return [409, { error: 'Video is not ready', code: 'video_not_ready' }];
    });
    const c = client(m);
    const a = await c.playback(7), b = await c.playbackUrl(7);
    assert.strictEqual(a.url, b); assert.strictEqual(n, 1, 'second call served from the cache'); assert(a.protected && a.expiresAt > new Date());
    const real = Date.now; Date.now = () => real() + 70 * 1000;   // 50 s left of 120: inside the one-minute margin
    try { assert(/tok2/.test(await c.playbackUrl(7)), 'renewed'); } finally { Date.now = real; }
    const open = await c.playback(8);
    assert.deepStrictEqual([open.protected, open.expiresAt], [false, null]);
    await assert.rejects(c.playbackUrl(9), (e) => e.code === 'video_not_ready' && e.status === 409);
    await c.delete(7);   // deleting forgets the cached link
    m.close();
});

test('protection and analytics hit the right routes', async () => {
    const m = await mock((c) => [200, { ok: c.method + ' ' + c.url }]);
    const c = client(m);
    await c.protection.get(); await c.protection.update({ mode: 'enforce', domains: ['example.com'] });
    await c.analytics.overview({ days: 7 }); await c.analytics.video(12);
    assert.deepStrictEqual(m.calls.map((x) => x.method + ' ' + x.url), ['GET /api/v1/protection', 'POST /api/v1/protection', 'GET /api/v1/analytics/overview?days=7', 'GET /api/v1/analytics/video/12']);
    assert.deepStrictEqual(m.calls[1].body, { mode: 'enforce', domains: ['example.com'] });
    m.close();
});

test('a redirect is never followed with the key attached, and a dead host is a network_error', async () => {
    const m = await mock(() => [302, {}, { Location: 'https://evil.example/steal' }]);
    await assert.rejects(client(m, { maxRetries: 0 }).credits(), (e) => e.code === 'network_error');
    m.close();
    await assert.rejects(client({ base: 'http://127.0.0.1:1' }, { maxRetries: 0, timeoutMs: 500 }).credits(), (e) => e.code === 'network_error');
});

test('the ESM entry exposes the same names', async () => {
    const esm = await import('../src/index.mjs');
    assert.strictEqual(esm.VideoFlowEngine, VideoFlowEngine); assert.strictEqual(esm.default, VideoFlowEngine);
    assert(esm.VideoFlowEngineError && esm.VideoFailedError && esm.WaitTimeoutError);
});
