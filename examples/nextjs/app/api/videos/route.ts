import { NextResponse } from 'next/server';
import { VideoFlowEngineError } from '@videoflowengine/node';
import { vfe } from '@/lib/vfe';

export const runtime = 'nodejs';

function fail(e: unknown) {
  if (e instanceof VideoFlowEngineError) {
    return NextResponse.json({ error: e.message, code: e.code }, { status: e.status || 502 });
  }
  return NextResponse.json({ error: 'Unexpected error' }, { status: 500 });
}

// GET /api/videos: list your videos.
export async function GET() {
  try {
    return NextResponse.json(await vfe.list({ limit: 50 }));
  } catch (e) {
    return fail(e);
  }
}

// POST /api/videos: multipart form with "file" and optional "title".
// IMPORTANT: add your own sign-in check here before using this in a real app.
// Anyone who can call this route can spend your encoding minutes.
export async function POST(req: Request) {
  try {
    const form = await req.formData();
    const file = form.get('file');
    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Send a video file in the "file" field.' }, { status: 400 });
    }
    const title = String(form.get('title') || '').trim() || undefined;
    const { id, status } = await vfe.upload(new Uint8Array(await file.arrayBuffer()), { filename: file.name, title });
    return NextResponse.json({ id, status });
  } catch (e) {
    return fail(e);
  }
}
