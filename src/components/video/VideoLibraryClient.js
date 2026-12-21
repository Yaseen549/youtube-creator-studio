'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowUpRight,
  Clapperboard,
  Film,
  Plus,
  Search,
} from 'lucide-react';
import { formatDuration, formatFileSize } from '@/lib/video/clientProbe';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { Select } from '@/components/ui/Input';
import { EmptyState, Skeleton } from '@/components/ui/States';
import { Tabs } from '@/components/ui/Tabs';

const FORMAT_TABS = [
  { id: 'all', label: 'All Videos' },
  { id: 'shorts', label: 'Shorts (9:16)' },
  { id: 'standard', label: 'Standard (16:9)' },
  { id: 'square', label: 'Square (1:1)' },
];

export function VideoLibraryClient() {
  const [search, setSearch] = useState('');
  const [format, setFormat] = useState('all');
  const [status, setStatus] = useState('all');
  const [sort, setSort] = useState('newest');
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState(null);

  const loadVideos = useCallback(async () => {
    setLoading(true);
    setErrorState(null);

    const params = new URLSearchParams();
    if (search.trim()) params.set('search', search.trim());
    if (format !== 'all') params.set('format', format);
    if (status !== 'all') params.set('status', status);
    params.set('sort', sort);

    try {
      const response = await fetch(`/api/projects?${params.toString()}`);
      const payload = await response.json();

      if (!response.ok || !payload.ok) {
        setErrorState({
          code: payload?.error?.code || 'LOAD_FAILED',
          message:
            payload?.error?.message || 'Could not load your video library.',
        });
        setItems([]);
        return;
      }

      setItems(payload.data?.items || []);
    } catch {
      setErrorState({
        code: 'NETWORK_ERROR',
        message: 'Something went wrong while loading your video library.',
      });
    } finally {
      setLoading(false);
    }
  }, [search, format, status, sort]);

  useEffect(() => {
    const timer = setTimeout(() => {
      loadVideos();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadVideos]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Video Library
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Browse imported MP4 videos, check their inspected properties, and open any project.
          </p>
        </div>
        <Link href="/create">
          <Button>
            <Plus className="h-4 w-4" />
            <span>Import New Video</span>
          </Button>
        </Link>
      </div>

      <Card>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="relative w-full lg:max-w-xs">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-zinc-400" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search by title or filename..."
                className="w-full rounded-lg border border-zinc-200 bg-white py-2 pl-9 pr-3 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none"
              />
            </div>

            <Tabs items={FORMAT_TABS} activeId={format} onChange={setFormat} />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:max-w-md">
            <Select
              id="library-status-filter"
              label="Status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
              options={[
                { value: 'all', label: 'All statuses' },
                { value: 'Draft', label: 'Draft' },
                { value: 'Ready', label: 'Ready' },
                { value: 'Published', label: 'Published' },
                { value: 'Failed', label: 'Failed' },
              ]}
            />
            <Select
              id="library-sort"
              label="Sort by"
              value={sort}
              onChange={(e) => setSort(e.target.value)}
              options={[
                { value: 'newest', label: 'Newest updated' },
                { value: 'oldest', label: 'Oldest updated' },
                { value: 'title_asc', label: 'Title (A–Z)' },
                { value: 'size_desc', label: 'Largest file' },
                { value: 'duration_desc', label: 'Longest duration' },
              ]}
            />
          </div>
        </CardContent>
      </Card>

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2, 3, 4].map((idx) => (
            <Card key={idx}>
              <CardContent className="space-y-3 p-5">
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
                <Skeleton className="h-9 w-full" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : errorState ? (
        <Card>
          <CardContent className="flex flex-col items-start justify-between gap-4 p-6 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div>
                <h2 className="text-sm font-semibold text-zinc-900">
                  Unable to load video library
                </h2>
                <p className="mt-1 text-sm text-zinc-600">{errorState.message}</p>
              </div>
            </div>
            <div className="flex shrink-0 gap-2">
              <Button variant="secondary" size="sm" onClick={loadVideos}>
                Try Again
              </Button>
              <Link href="/integrations">
                <Button size="sm">Check Connections</Button>
              </Link>
            </div>
          </CardContent>
        </Card>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Film}
          title="No videos match your view"
          description="Select and inspect a completed MP4 video in Create Video to save it to your library."
          action={
            <Link href="/create">
              <Button variant="secondary">Import Your First Video</Button>
            </Link>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {items.map((project) => {
            const v = project.video;
            return (
              <Card key={project.id} className="transition-colors hover:border-zinc-300">
                <CardContent className="space-y-4 p-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="truncate text-base font-semibold text-zinc-900">
                        {project.title}
                      </h2>
                      <p className="mt-0.5 truncate text-xs text-zinc-500">
                        {v?.original_filename || 'No video file linked yet'}
                      </p>
                    </div>
                    <Badge tone={project.status}>{project.status}</Badge>
                  </div>

                  {v ? (
                    <div className="grid grid-cols-3 gap-2 rounded-lg border border-zinc-100 bg-zinc-50 p-3 text-xs">
                      <div>
                        <span className="text-zinc-500">Duration</span>
                        <p className="mt-0.5 tabular-nums font-medium text-zinc-900">
                          {formatDuration(
                            v.duration_seconds !== null ? Number(v.duration_seconds) : null
                          )}
                        </p>
                      </div>
                      <div>
                        <span className="text-zinc-500">Resolution</span>
                        <p className="mt-0.5 tabular-nums font-medium text-zinc-900">
                          {v.width && v.height ? `${v.width}×${v.height}` : '—'}
                        </p>
                      </div>
                      <div>
                        <span className="text-zinc-500">Size</span>
                        <p className="mt-0.5 tabular-nums font-medium text-zinc-900">
                          {formatFileSize(v.file_size_bytes)}
                        </p>
                      </div>
                    </div>
                  ) : null}

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-3">
                    <span className="text-xs text-zinc-500">
                      {v?.inspection_source === 'ffprobe'
                        ? `Inspected${v.video_codec ? ` • ${v.video_codec.toUpperCase()}` : ''}`
                        : 'Basic inspection'}
                    </span>

                    <div className="flex items-center gap-2">
                      <Link href={`/library/${project.id}`}>
                        <Button variant="secondary" size="sm">
                          <span>Open Video</span>
                          <ArrowUpRight className="h-3.5 w-3.5" />
                        </Button>
                      </Link>
                      <Link href={`/create?projectId=${project.id}`}>
                        <Button size="sm">
                          <Clapperboard className="h-3.5 w-3.5" />
                          <span>Studio</span>
                        </Button>
                      </Link>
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
