export interface VideoFlowEngineOptions {
    /** Your project's API key. Defaults to process.env.VIDEOFLOWENGINE_API_KEY. Keep it on your server. */
    apiKey?: string;
    /** Defaults to https://api.videoflowengine.com. Must be https (http only for localhost). */
    baseUrl?: string;
    /** Per request, in milliseconds. Default 30000. */
    timeoutMs?: number;
    /** Extra tries for reads after a network error, 429 or 5xx. Default 2. */
    maxRetries?: number;
    fetch?: typeof fetch;
    dangerouslyAllowBrowser?: boolean;
}

export type VideoStatus = 'queued' | 'processing' | 'ready' | 'failed' | (string & {});

export interface VideoSummary {
    video_id: number;
    title: string | null;
    status: VideoStatus;
    progress: number | null;
    duration_sec: number | null;
    file_size_mb: number | null;
    total_views: number;
    thumbnail_url: string | null;
    fail_reason: string | null;
    created_at: string;
}
export interface VideoList { total: number; videos: VideoSummary[]; }

export interface Video {
    video_id: number;
    status: VideoStatus;
    progress: number | null;
    hls_url: string | null;
    total_views: number;
    duration_sec: number;
    thumbnail_url: string | null;
    fail_reason: string | null;
}

export interface UploadOptions {
    title?: string;
    /** Name of the file, used for its extension. Defaults to the path's file name. */
    filename?: string;
    /** Your own whole-number id (1 to 2147483647), unique in the project. Default: a random one. */
    id?: number;
}
export interface Queued { id: number; status: VideoStatus; }

export interface WaitOptions {
    /** Give up after this long. Default 30 minutes. */
    timeoutMs?: number;
    /** Default 5000. */
    intervalMs?: number;
    onProgress?: (video: Video) => void;
}

export interface Playback { url: string; protected: boolean; expiresAt: Date | null; }

export interface ProtectionSettings {
    success?: boolean;
    mode: 'off' | 'log' | 'enforce';
    domains: string[];
    encrypt: boolean;
    country_mode: 'off' | 'allow' | 'deny';
    countries: string[];
    token_ttl_sec?: number;
}
export interface ProtectionUpdate {
    mode?: 'off' | 'log' | 'enforce';
    domains?: string[] | string;
    encrypt?: boolean;
    country_mode?: 'off' | 'allow' | 'deny';
    countries?: string[] | string;
    allow_any_site?: boolean;
}

export class VideoFlowEngineError extends Error {
    /** HTTP status, 0 when no response arrived. */
    status: number;
    /** Stable machine word: 'no_credits', 'video_not_found', 'video_not_ready', 'invalid_api_key', 'rate_limited', ... */
    code: string;
    body: unknown;
}
export class VideoFailedError extends VideoFlowEngineError { videoId: number; reason: string | null; }
export class WaitTimeoutError extends VideoFlowEngineError { videoId: number; }

export class VideoFlowEngine {
    constructor(options?: VideoFlowEngineOptions);
    readonly baseUrl: string;

    credits(): Promise<{ credits_minutes: number }>;
    creditsHistory(): Promise<{ purchases: Array<{ pack: string; minutes: number; amount_paid: number; created_at: string }> }>;

    list(opts?: { limit?: number; offset?: number }): Promise<VideoList>;
    get(id: number): Promise<Video>;
    delete(id: number): Promise<{ success: boolean }>;

    upload(source: string | Uint8Array | Blob, opts?: UploadOptions): Promise<Queued>;
    importUrl(url: string, opts?: Pick<UploadOptions, 'title' | 'id'>): Promise<Queued>;
    waitUntilReady(id: number, opts?: WaitOptions): Promise<Video>;

    playback(id: number): Promise<Playback>;
    playbackUrl(id: number): Promise<string>;

    protection: {
        get(): Promise<ProtectionSettings>;
        update(settings: ProtectionUpdate): Promise<ProtectionSettings>;
    };
    analytics: {
        overview(opts?: { days?: number }): Promise<unknown>;
        video(id: number): Promise<unknown>;
    };
}
export default VideoFlowEngine;
