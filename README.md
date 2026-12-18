# @videoflowengine/node

Node.js SDK for [VideoFlowEngine](https://videoflowengine.com): upload a video (or import it from a link), let it encode to adaptive HLS, and get an address your player can load. Zero dependencies, TypeScript types included, ESM and CommonJS.

> **Early release (0.x).** The API can still change before 1.0. Pin the version you use.

## Server-side only

Your API key is a secret. Use this package in your backend (Node, Next.js route handlers and server actions, Express, serverless functions). **Never put the key in browser code.** The SDK refuses to start in a browser unless you pass `dangerouslyAllowBrowser: true`.

## Install

```bash
npm install @videoflowengine/node
```

Node.js 18 or newer.

## Get an API key

1. Sign in at [app.videoflowengine.com](https://app.videoflowengine.com).
2. On the overview, press **Create project**. A new project starts with 30 free encoding minutes.
3. Copy the key (it starts with `vfhls_`). It is shown once; you can show it again later under Settings.

Keep it in an environment variable, not in your code:

```bash
export VIDEOFLOWENGINE_API_KEY=vfhls_...
```

## Quick start

```js
import { VideoFlowEngine } from '@videoflowengine/node';

const vfe = new VideoFlowEngine();   // reads VIDEOFLOWENGINE_API_KEY

// 1. Upload (a file path, Buffer, Uint8Array or Blob) and start encoding
const { id } = await vfe.upload('./intro.mp4', { title: 'Intro' });

// 2. Wait until it is ready (throws if encoding fails)
await vfe.waitUntilReady(id, { onProgress: (v) => console.log(v.status, v.progress) });

// 3. Get the address to give your player
const url = await vfe.playbackUrl(id);   // an .m3u8 playlist address
```

CommonJS works too: `const { VideoFlowEngine } = require('@videoflowengine/node');`

Playing the result needs an HLS-capable player on your page, for example [hls.js](https://github.com/video-dev/hls.js) (Safari plays HLS natively):

```js
const hls = new Hls(); hls.loadSource(url); hls.attachMedia(videoElement);
```

## Examples

- `examples/basic.mjs`: upload a file, wait for it, print the playback address.
- `examples/nextjs`: a small Next.js app that uploads, lists and plays videos. See its README.

## Methods

| Method | What it does |
|---|---|
| `upload(source, { title, filename, id })` | Upload a file and queue encoding. Returns `{ id, status }`. |
| `importUrl(url, { title, id })` | Encode from a public link instead of uploading. |
| `waitUntilReady(id, { timeoutMs, intervalMs, onProgress })` | Poll until ready. Throws `VideoFailedError` or `WaitTimeoutError`. |
| `get(id)` / `list({ limit, offset })` / `delete(id)` | Read one video, list newest first, delete one. |
| `playback(id)` / `playbackUrl(id)` | Address to play. With protection on it is a signed link; the SDK reuses it until a minute before it expires. |
| `credits()` / `creditsHistory()` | Encoding minutes left, recent purchases. |
| `protection.get()` / `protection.update({...})` | Who may play your videos (allowed sites, countries, encryption for new videos). |
| `analytics.overview({ days })` / `analytics.video(id)` | Views and watch statistics. |

Video ids are whole numbers (1 to 2147483647). If you do not pass `id`, the SDK picks a random one.

## Errors

Every failure is a `VideoFlowEngineError` with `status` (HTTP status, `0` if no response) and a stable `code`. Build on `code`, not on the message.

```js
import { VideoFlowEngineError } from '@videoflowengine/node';

try {
  await vfe.upload('./big.mp4');
} catch (e) {
  if (e instanceof VideoFlowEngineError && e.code === 'no_credits') {
    // buy more encoding minutes
  } else throw e;
}
```

Codes you will meet: `missing_api_key`, `invalid_api_key`, `no_credits`, `video_not_found`, `video_not_ready`, `video_too_long`, `storage_limit`, `video_limit`, `rate_limited`, `invalid_request`, `server_error`, plus SDK-side `network_error`, `upload_failed`, `file_too_large`, `video_failed`, `wait_timeout`.

Reads (`get`, `list`, `credits`, ...) are retried a couple of times after a network error, a 429 or a 5xx. Writes are never repeated automatically.

## Options

```js
new VideoFlowEngine({
  apiKey: '...',          // default: process.env.VIDEOFLOWENGINE_API_KEY
  baseUrl: '...',         // default: https://api.videoflowengine.com (https only; http allowed for localhost)
  timeoutMs: 30000,
  maxRetries: 2,
  fetch: customFetch,     // optional
});
```

## Security notes

- The key is sent only to the VideoFlowEngine API, in a header, over https. It is not sent to the storage address used for the file upload, and redirects are never followed with it.
- The client object does not print the key (`console.log`, `JSON.stringify`).
- Playback links from `playback()` cover a whole video, not one viewer, and last a while (about 12 hours by default). Treat them as sharable until they expire, and use `protection.update()` to limit which sites can play.

Report a vulnerability privately: see [SECURITY.md](SECURITY.md).

## Contributing

Bug reports and pull requests are welcome. Run the tests with `npm test` (no network needed; they use a local mock server).

## Licence

MIT
