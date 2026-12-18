import Link from 'next/link';
import Player from '@/components/Player';

export default async function Watch({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  return (
    <main>
      <p><Link href="/">&larr; All videos</Link></p>
      <h1>Video {id}</h1>
      <Player videoId={id} />
    </main>
  );
}
