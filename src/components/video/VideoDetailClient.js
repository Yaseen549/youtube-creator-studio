'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  Clapperboard,
  Save,
  Trash2,
  Video,
} from 'lucide-react';
import {
  formatBitrate,
  formatDuration,
  formatFileSize,
} from '@/lib/video/clientProbe';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card';
import { Input, Textarea } from '@/components/ui/Input';
import { ConfirmDialog } from '@/components/ui/Modal';
import { Skeleton } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';
import { ThumbnailStudio } from '@/components/thumbnail/ThumbnailStudio';

export function VideoDetailClient({ projectId }) {
  const router = useRouter();
  const { notify } = useToast();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [project, setProject] = useState(null);
  const [title, setTitle] = useState('');
  const [scriptText, setScriptText] = useState('');
  const [userContext, setUserContext] = useState('');
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);

  useEffect(() => {
    let active = true;
    fetch(`/api/projects/${projectId}`)
      .then(async (res) => ({ ok: res.ok, payload: await res.json() }))
      .then(({ ok, payload }) => {
        if (!active) return;
        if (!ok || !payload.ok) {
          setError(payload?.error?.message || 'Could not load this video.');
          return;
        }
        const loaded = payload.data.project;
        setProject(loaded);
        setTitle(loaded.title || '');
        setScriptText(loaded.script_text || '');
        setUserContext(loaded.user_context || '');
      })
      .catch(() => {
        if (active) setError('Something went wrong while loading this video.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [projectId]);

  async function handleSave() {
    setSaving(true);
    try {
      const response = await fetch(`/api/projects/${projectId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: title.trim() || project?.title,
          scriptText: scriptText.trim() || null,
          scriptSource: scriptText.trim() ? 'manual' : 'none',
          userContext: userContext.trim() || null,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        notify({
          title: 'Save failed',
          message: result?.error?.message || 'Could not update project.',
          tone: 'error',
        });
        return;
      }
      setProject(result.data.project);
      notify({
        title: 'Changes saved',
        message: 'Your video details and script were updated.',
        tone: 'success',
      });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    try {
      const response = await fetch(`/api/projects/${projectId}`, {
        method: 'DELETE',
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        notify({
          title: 'Could not delete',
          message: result?.error?.message || 'Please try again.',
          tone: 'error',
        });
        return;
      }
      notify({
        title: 'Removed from library',
        message: 'The project and its stored video file were deleted.',
        tone: 'success',
      });
      router.push('/library');
      router.refresh();
    } finally {
      setDeleting(false);
      setDeleteConfirmOpen(false);
    }
  }

  if (loading) {
    return (
      <div className="space-y-6">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (error || !project) {
    return (
      <Card>
        <CardContent className="space-y-4 p-6">
          <div className="flex items-start gap-3">
            <AlertCircle className="mt-0.5 h-5 w-5 text-rose-600" />
            <div>
              <h1 className="text-base font-semibold text-zinc-900">
                Video unavailable
              </h1>
              <p className="mt-1 text-sm text-zinc-600">
                {error || 'This project could not be found.'}
              </p>
            </div>
          </div>
          <Link href="/library">
            <Button variant="secondary" size="sm">
              <ArrowLeft className="h-4 w-4" />
              <span>Back to Video Library</span>
            </Button>
          </Link>
        </CardContent>
      </Card>
    );
  }

  const v = project.video;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <Link
            href="/library"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back to Video Library</span>
          </Link>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
              {project.title}
            </h1>
            <Badge tone={project.status}>{project.status}</Badge>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setDeleteConfirmOpen(true)}
          >
            <Trash2 className="h-4 w-4 text-rose-600" />
            <span>Delete</span>
          </Button>
          <Link href={`/create?projectId=${project.id}`}>
            <Button>
              <Clapperboard className="h-4 w-4" />
              <span>Continue in Create Studio</span>
            </Button>
          </Link>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-6 lg:col-span-5">
          <Card>
            <CardHeader>
              <CardTitle>Video Preview &amp; Specs</CardTitle>
              <CardDescription>
                {v?.original_filename || 'Imported MP4 file'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {v?.id ? (
                <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-950">
                  <video
                    src={`/api/videos/${v.id}/stream`}
                    controls
                    playsInline
                    className={`mx-auto max-h-80 w-full object-contain ${
                      project.video_format === 'shorts' ? 'max-w-[240px]' : ''
                    }`}
                  />
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-zinc-200 bg-zinc-50 px-4 py-8 text-center">
                  <Video className="mb-2 h-6 w-6 text-zinc-400" />
                  <p className="text-sm font-medium text-zinc-900">
                    No video file linked
                  </p>
                </div>
              )}

              {v ? (
                <dl className="grid grid-cols-2 gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 text-xs">
                  <div>
                    <dt className="text-zinc-500">Duration</dt>
                    <dd className="mt-0.5 tabular-nums font-medium text-zinc-900">
                      {formatDuration(
                        v.duration_seconds !== null ? Number(v.duration_seconds) : null
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Resolution</dt>
                    <dd className="mt-0.5 tabular-nums font-medium text-zinc-900">
                      {v.width && v.height ? `${v.width} × ${v.height}` : 'Unavailable'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Aspect Ratio</dt>
                    <dd className="mt-0.5 tabular-nums font-medium text-zinc-900">
                      {v.aspect_ratio || 'Unavailable'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">File Size</dt>
                    <dd className="mt-0.5 tabular-nums font-medium text-zinc-900">
                      {formatFileSize(v.file_size_bytes)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Frame Rate</dt>
                    <dd className="mt-0.5 tabular-nums font-medium text-zinc-900">
                      {v.fps ? `${v.fps} FPS` : 'Not extracted'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Video Codec</dt>
                    <dd className="mt-0.5 font-medium uppercase text-zinc-900">
                      {v.video_codec || 'Not extracted'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Audio Codec</dt>
                    <dd className="mt-0.5 font-medium uppercase text-zinc-900">
                      {v.audio_codec || 'Not extracted'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-zinc-500">Bitrate</dt>
                    <dd className="mt-0.5 tabular-nums font-medium text-zinc-900">
                      {formatBitrate(v.bitrate_bps) || 'Not extracted'}
                    </dd>
                  </div>
                </dl>
              ) : null}
            </CardContent>
          </Card>

          <ThumbnailStudio
            project={project}
            onProjectUpdated={(updated) => setProject(updated)}
          />
        </div>

        <div className="lg:col-span-7">
          <Card>
            <CardHeader>
              <CardTitle>Project Details &amp; Script</CardTitle>
              <CardDescription>
                Update the working title, script, or topic notes for this video
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <Input
                id="detail-title"
                label="Project Name"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
              <Textarea
                id="detail-script"
                label="Script or Narration"
                rows={8}
                value={scriptText}
                onChange={(e) => setScriptText(e.target.value)}
                placeholder="Paste your narration script or talking points..."
              />
              <Textarea
                id="detail-context"
                label="Topic Notes (Optional)"
                rows={3}
                value={userContext}
                onChange={(e) => setUserContext(e.target.value)}
              />
              <div className="flex justify-end">
                <Button onClick={handleSave} loading={saving}>
                  <Save className="h-4 w-4" />
                  <span>Save Changes</span>
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={deleteConfirmOpen}
        onClose={() => setDeleteConfirmOpen(false)}
        onConfirm={handleDelete}
        title="Delete this project?"
        description="This removes the saved video details, script, and the imported copy stored inside your studio folder."
        confirmLabel="Delete Project"
        variant="danger"
        loading={deleting}
      />
    </div>
  );
}
