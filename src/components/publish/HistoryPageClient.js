'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { PublishingHistoryList } from '@/components/publish/PublishingHistoryList';
import { useToast } from '@/components/ui/Toast';

export function HistoryPageClient({ initialItems = [] }) {
  const router = useRouter();
  const { notify } = useToast();
  const [items, setItems] = useState(initialItems);
  const [retryingJobId, setRetryingJobId] = useState(null);
  const [refreshingJobId, setRefreshingJobId] = useState(null);

  async function reloadHistory() {
    try {
      const res = await fetch('/api/publish/history', { cache: 'no-store' });
      const json = await res.json();
      if (res.ok && json?.ok) {
        setItems(json.data.items || []);
      }
    } catch {
      // Non-fatal
    }
  }

  async function handleRetryJob(jobId) {
    setRetryingJobId(jobId);
    try {
      const res = await fetch(`/api/publish/jobs/${jobId}/retry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        notify({
          title: 'Could not retry upload',
          message: json?.error?.message || 'Please try again in a moment.',
          tone: 'error',
        });
        return;
      }
      notify({
        title: 'Retry started',
        message: 'Creator Studio is resuming safely without duplicating your video.',
        tone: 'info',
      });
      await reloadHistory();
      router.refresh();
    } finally {
      setRetryingJobId(null);
    }
  }

  async function handleRefreshJob(jobId) {
    setRefreshingJobId(jobId);
    try {
      const res = await fetch(`/api/publish/jobs/${jobId}?refresh=1`, {
        cache: 'no-store',
      });
      if (res.ok) {
        await reloadHistory();
        router.refresh();
      }
    } finally {
      setRefreshingJobId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          Publishing History
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Track upload progress, processing states, scheduled releases, verified YouTube links, and safe retries.
        </p>
      </div>

      <PublishingHistoryList
        items={items}
        onRetryJob={handleRetryJob}
        onRefreshJob={handleRefreshJob}
        retryingJobId={retryingJobId}
        refreshingJobId={refreshingJobId}
        showFilters={true}
      />
    </div>
  );
}
