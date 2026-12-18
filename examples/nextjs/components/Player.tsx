'use client';

import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';

// Asks OUR server for the playback address (the API key stays on the server),
// then plays the HLS stream. Safari and iOS play HLS natively; other browsers use hls.js.
export default function Player({ videoId }: { videoId: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let hls: Hls | undefined;
    let cancelled = false;

    (async () => {
      const res = await fetch(`/api/videos/${videoId}/playback`);
      const data = await res.json();
      if (cancelled) return;
      if (!res.ok) { setError(data.error || 'Could not load the video'); return; }
      const video = ref.current;
      if (!video) return;
      if (video.canPlayType('application/vnd.apple.mpegurl')) {
        video.src = data.url;
      } else if (Hls.isSupported()) {
        hls = new Hls();
        hls.loadSource(data.url);
        hls.attachMedia(video);
      } else {
        setError('This browser cannot play HLS video.');
      }
    })();

    return () => { cancelled = true; hls?.destroy(); };
  }, [videoId]);

  return (
    <>
      <video ref={ref} controls playsInline style={{ width: '100%', background: '#000', borderRadius: 10 }} />
      {error && <p style={{ color: '#b91c1c' }}>{error}</p>}
    </>
  );
}
