'use client';

import { FormEvent, useState } from 'react';
import { useRouter } from 'next/navigation';

export default function UploadForm() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    setBusy(true);
    setMessage('Uploading...');
    try {
      const res = await fetch('/api/videos', { method: 'POST', body: new FormData(form) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      setMessage(`Uploaded. Video ${data.id} is encoding.`);
      form.reset();
      router.refresh();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} style={{ display: 'grid', gap: 10, margin: '20px 0', padding: 16, border: '1px solid #e5e7eb', borderRadius: 10 }}>
      <b>Upload a video</b>
      <input name="title" placeholder="Title (optional)" />
      <input name="file" type="file" accept="video/*" required />
      <button disabled={busy} type="submit">{busy ? 'Working...' : 'Upload'}</button>
      {message && <small>{message}</small>}
    </form>
  );
}
