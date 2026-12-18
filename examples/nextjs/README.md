# Next.js example

A small app that uploads videos, lists them with their encoding status, and plays them, using `@videoflowengine/node` from Next.js (App Router).

What it shows:

- `lib/vfe.ts`: one client, created on the server. The API key is read from the environment and never reaches the browser.
- `app/page.tsx`: a server component that lists your videos and minutes left.
- `app/api/videos/route.ts`: lists videos, and uploads a file the browser sends.
- `app/api/videos/[id]/playback/route.ts`: returns the address of a video's stream.
- `components/Player.tsx`: plays that stream with hls.js (Safari plays it natively).

## Run it

You need Node.js 18 or newer and a project API key (sign up at https://app.videoflowengine.com and press **Create project**; it comes with 30 free encoding minutes).

```bash
cd examples/nextjs
cp .env.example .env.local   # then paste your key into .env.local
npm install
npm run dev
```

Open http://localhost:3000.

## Before you use this in a real app

- **Add sign-in checks.** The routes in this example are open. Anyone who can call `POST /api/videos` can spend your encoding minutes, and anyone who can call the playback route can get a stream address. Check who the user is first.
- **Large files.** This example sends the file to your server, which sends it on. Some hosts limit request size (for example, serverless platforms commonly allow only a few megabytes). For large files, upload from a server that has no such limit, or use `vfe.importUrl()` with a link to the file.
- **Keep the key on the server.** Never put it in code that runs in the browser, and never name it `NEXT_PUBLIC_...`.
