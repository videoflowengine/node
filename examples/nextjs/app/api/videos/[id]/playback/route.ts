import { NextResponse } from 'next/server';
import { VideoFlowEngineError } from '@videoflowengine/node';
import { vfe } from '@/lib/vfe';

export const runtime = 'nodejs';

// GET /api/videos/123/playback: the address of the video's HLS playlist.
// Check here that the signed-in user may watch this video before returning it.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const videoId = Number(id);
  if (!Number.isInteger(videoId)) return NextResponse.json({ error: 'Bad video id' }, { status: 400 });
  try {
    return NextResponse.json({ url: await vfe.playbackUrl(videoId) });
  } catch (e) {
    if (e instanceof VideoFlowEngineError) {
      return NextResponse.json({ error: e.message, code: e.code }, { status: e.status || 502 });
    }
    return NextResponse.json({ error: 'Unexpected error' }, { status: 500 });
  }
}
