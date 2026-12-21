'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertCircle, Clapperboard, FileEdit, Plus } from 'lucide-react';
import { formatDuration, formatFileSize } from '@/lib/video/clientProbe';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { EmptyState, Skeleton } from '@/components/ui/States';

export function DraftsClient() {
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [errorState, setErrorState] = useState(null);

  const loadDrafts = useCallback(async () => {
    setLoading(true);
    setErrorState(null);
    try {
      const response = await fetch('/api/projects?status=Draft,Ready&sort=newest');
      const payload = await response.json();
      if (!response.ok || !payload.ok) {
        setErrorState({
          code: payload?.error?.code || 'LOAD_FAILED',
          message: payload?.error?.message || 'Could not load drafts.',
        });
        setItems([]);
        return;
      }
      setItems(payload.data?.items || []);
    } catch {
      setErrorState({
        code: 'NETWORK_ERROR',
        message: 'Something went wrong while loading drafts.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadDrafts();
  }, [loadDrafts]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Drafts
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Resume saved video details and unfinished publishing projects without losing edits.
          </p>
        </div>
        <Link href="/create">
          <Button>
            <Plus className="h-4 w-4" />
            <span>Create a New Video</span>
          </Button>
        </Link>
      </div>

      {loading ? (
        <div className="space-y-3">
          <Skeleton className="h-20 w-full" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : errorState ? (
        <Card>
          <CardContent className="flex flex-col items-start justify-between gap-4 p-6 sm:flex-row sm:items-center">
            <div className="flex items-start gap-3">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div>
                <h2 className="text-sm font-semibold text-zinc-900">
                  Unable to load drafts
                </h2>
                <p className="mt-1 text-sm text-zinc-600">{errorState.message}</p>
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={loadDrafts}>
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
          icon={FileEdit}
          title="No saved drafts yet"
          description="When you save a video project to your library or as a draft, you can reopen it here with all scripts and details intact."
          action={
            <Link href="/create">
              <Button variant="secondary">Start a Draft</Button>
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {items.map((project) => (
            <Card key={project.id}>
              <CardContent className="flex flex-col justify-between gap-4 p-5 sm:flex-row sm:items-center">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2.5">
                    <h2 className="truncate text-base font-semibold text-zinc-900">
                      {project.title}
                    </h2>
                    <Badge tone={project.status}>{project.status}</Badge>
                  </div>
                  <p className="text-xs text-zinc-500">
                    {project.video?.original_filename || 'No video linked'}
                    {project.video
                      ? ` • ${formatDuration(
                          project.video.duration_seconds !== null
                            ? Number(project.video.duration_seconds)
                            : null
                        )} • ${formatFileSize(project.video.file_size_bytes)}`
                      : ''}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  <Link href={`/library/${project.id}`}>
                    <Button variant="secondary" size="sm">
                      Open Details
                    </Button>
                  </Link>
                  <Link href={`/create?projectId=${project.id}`}>
                    <Button size="sm">
                      <Clapperboard className="h-3.5 w-3.5" />
                      <span>Resume in Studio</span>
                    </Button>
                  </Link>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
