import { listPublishingHistory } from '@/services/youtube/publishingService';
import { HistoryPageClient } from '@/components/publish/HistoryPageClient';

export const dynamic = 'force-dynamic';

export default async function PublishingHistoryPage() {
  let items = [];
  try {
    items = listPublishingHistory({ limit: 100 });
  } catch {
    items = [];
  }

  return <HistoryPageClient initialItems={items} />;
}
