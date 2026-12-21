'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  History,
  Image as ImageIcon,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { Tabs } from '@/components/ui/Tabs';
import { EmptyState } from '@/components/ui/States';

const STATUS_TABS = [
  { id: 'all', label: 'All' },
  { id: 'Published', label: 'Published' },
  { id: 'Scheduled', label: 'Scheduled' },
  { id: 'Processing', label: 'Processing' },
  { id: 'Uploading', label: 'Uploading' },
  { id: 'Failed', label: 'Failed' },
];

function formatDateTime(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export function PublishingHistoryList({
  items = [],
  onRetryJob,
  onRefreshJob,
  retryingJobId = null,
  refreshingJobId = null,
  showFilters = true,
  emptyTitle = 'No publishing activity yet',
  emptyActionHref = '/publish',
  emptyActionLabel = 'Open Publishing Manager',
}) {
  const [statusFilter, setStatusFilter] = useState('all');
  const [dateFilter, setDateFilter] = useState('');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredItems = items.filter((item) => {
    if (statusFilter !== 'all' && item.uploadStatus !== statusFilter) {
      return false;
    }
    if (dateFilter) {
      const targetDate = (
        item.publishedAt ||
        item.scheduledPublishAt ||
        item.createdAt ||
        ''
      ).slice(0, 10);
      if (targetDate !== dateFilter) return false;
    }
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const hay = `${item.videoTitle || ''} ${item.sourceFilename || ''} ${
        item.youtubeVideoId || ''
      }`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="space-y-4">
      {showFilters ? (
        <Card>
          <CardContent className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <Tabs
              items={STATUS_TABS}
              activeId={statusFilter}
              onChange={setStatusFilter}
            />
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title or filename..."
                aria-label="Search publishing history"
                className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm text-zinc-800 focus:border-zinc-400 focus:outline-none"
              />
              <input
                type="date"
                value={dateFilter}
                onChange={(e) => setDateFilter(e.target.value)}
                aria-label="Filter by upload date"
                className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm text-zinc-800 focus:border-zinc-400 focus:outline-none"
              />
            </div>
          </CardContent>
        </Card>
      ) : null}

      {filteredItems.length === 0 ? (
        <EmptyState
          icon={History}
          title={emptyTitle}
          description="Every upload tracks live transfer progress, processing status, thumbnail results, verified YouTube links, and safe retry options here."
          action={
            emptyActionHref ? (
              <Link href={emptyActionHref}>
                <Button variant="secondary">{emptyActionLabel}</Button>
              </Link>
            ) : null
          }
        />
      ) : (
        <div className="space-y-3">
          {filteredItems.map((item) => {
            const isRetrying = retryingJobId === item.publishingJobId;
            const isRefreshing = refreshingJobId === item.publishingJobId;
            const thumbUrl = item.thumbnailAssetId
              ? `/api/assets/${item.thumbnailAssetId}/file`
              : null;

            return (
              <Card key={item.id}>
                <CardContent className="p-4 sm:p-5">
                  <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                    <div className="flex items-start gap-4 min-w-0">
                      <div className="flex h-20 w-28 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100">
                        {thumbUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={thumbUrl}
                            alt={`Thumbnail for ${item.videoTitle}`}
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <ImageIcon className="h-5 w-5 text-zinc-400" />
                        )}
                      </div>

                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="truncate text-base font-semibold text-zinc-900">
                            {item.videoTitle}
                          </h3>
                          <Badge tone={item.uploadStatus}>{item.uploadStatus}</Badge>
                          <Badge tone="Neutral" className="capitalize">
                            {item.privacyStatus}
                          </Badge>
                        </div>

                        <p className="text-xs text-zinc-500">
                          File: <span className="text-zinc-700">{item.sourceFilename}</span>
                          {item.totalBytes > 0 ? (
                            <span className="ml-2 tabular-nums">
                              ({formatBytes(item.bytesUploaded)} / {formatBytes(item.totalBytes)} —{' '}
                              {item.progressPercent}%)
                            </span>
                          ) : null}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-zinc-500">
                          <span>Started: {formatDateTime(item.createdAt)}</span>
                          {item.scheduledPublishAt ? (
                            <span className="inline-flex items-center gap-1 text-amber-800">
                              <CalendarClock className="h-3.5 w-3.5" />
                              Scheduled: {formatDateTime(item.scheduledPublishAt)}
                              {item.scheduledTimezone ? ` (${item.scheduledTimezone})` : ''}
                            </span>
                          ) : null}
                          {item.completedAt ? (
                            <span>Completed: {formatDateTime(item.completedAt)}</span>
                          ) : null}
                          <span>
                            Thumbnail:{' '}
                            <strong className="font-medium capitalize text-zinc-700">
                              {item.thumbnailStatus}
                            </strong>
                          </span>
                        </div>

                        {item.youtubeUrl ? (
                          <div className="pt-1">
                            <a
                              href={item.youtubeUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1.5 text-xs font-medium text-red-600 hover:text-red-700 hover:underline"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                              Watch on YouTube ({item.youtubeVideoId})
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          </div>
                        ) : null}

                        {item.errorDetails ? (
                          <div className="mt-2 flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-900">
                            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-rose-600" />
                            <span>{item.errorDetails}</span>
                          </div>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {item.uploadStatus === 'Processing' && item.publishingJobId && onRefreshJob ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => onRefreshJob(item.publishingJobId)}
                          loading={isRefreshing}
                          disabled={isRetrying}
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          Check status
                        </Button>
                      ) : null}

                      {item.canRetry && onRetryJob ? (
                        <Button
                          variant="primary"
                          size="sm"
                          onClick={() => onRetryJob(item.publishingJobId)}
                          loading={isRetrying}
                          disabled={isRefreshing}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          {item.youtubeVideoId && item.thumbnailStatus === 'failed'
                            ? 'Retry thumbnail'
                            : 'Retry upload'}
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
