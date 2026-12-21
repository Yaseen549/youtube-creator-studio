import { VideoDetailClient } from '@/components/video/VideoDetailClient';

export default async function VideoDetailPage({ params }) {
  const { id } = await params;
  return <VideoDetailClient projectId={id} />;
}
