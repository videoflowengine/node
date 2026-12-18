import Link from 'next/link';
import { VideoFlowEngineError } from '@videoflowengine/node';
import { vfe } from '@/lib/vfe';
import UploadForm from '@/components/UploadForm';

// Always read fresh data: videos change status while they encode.
export const dynamic = 'force-dynamic';

export default async function Home() {
  let videos: Awaited<ReturnType<typeof vfe.list>>['videos'] = [];
  let minutes: number | null = null;
  let problem = '';

  try {
    [{ videos }, { credits_minutes: minutes }] = await Promise.all([vfe.list({ limit: 50 }), vfe.credits()]);
  } catch (e) {
    problem = e instanceof VideoFlowEngineError ? `${e.code}: ${e.message}` : 'Could not reach VideoFlowEngine.';
  }

  return (
    <main>
      <h1>My videos</h1>
      {problem && <p style={{ color: '#b91c1c' }}>{problem} Check VIDEOFLOWENGINE_API_KEY in .env.local.</p>}
      {minutes !== null && <p>Encoding minutes left: <b>{minutes}</b></p>}

      <UploadForm />

      <h2>Library</h2>
      {videos.length === 0 && !problem && <p>No videos yet. Upload one above.</p>}
      <ul style={{ listStyle: 'none', padding: 0 }}>
        {videos.map((v) => (
          <li key={v.video_id} style={{ padding: '10px 0', borderBottom: '1px solid #e5e7eb' }}>
            {v.status === 'ready'
              ? <Link href={`/watch/${v.video_id}`}>{v.title || `Video ${v.video_id}`}</Link>
              : <span>{v.title || `Video ${v.video_id}`}</span>}
            {' '}<small style={{ color: '#6b7280' }}>
              {v.status}{v.status === 'processing' && v.progress != null ? ` ${Math.round(v.progress)}%` : ''}
              {v.status === 'failed' && v.fail_reason ? `: ${v.fail_reason}` : ''}
            </small>
          </li>
        ))}
      </ul>
      <p><small>Reload the page to refresh the status of videos that are still encoding.</small></p>
    </main>
  );
}
