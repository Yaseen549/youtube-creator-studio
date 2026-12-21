'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Loader2,
  RotateCcw,
  Save,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import { DEFAULT_APP_SETTINGS, PRIVACY_OPTIONS } from '@/lib/constants';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Input, Textarea } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { EmptyState } from '@/components/ui/States';
import { PublishingHistoryList } from '@/components/publish/PublishingHistoryList';

function formatBytes(bytes) {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

function formatDuration(seconds) {
  if (seconds === null || seconds === undefined) return 'Unknown length';
  const s = Math.round(Number(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export function PublishingManagerClient({
  initialProjects = [],
  initialSelectedProject = null,
  initialYouTubeStatus,
  initialCategories = [],
  initialHistory = [],
  defaultTimezone = DEFAULT_APP_SETTINGS.defaultTimezone,
}) {
  const router = useRouter();
  const videoProjects = useMemo(
    () => initialProjects.filter((p) => Boolean(p.video)),
    [initialProjects]
  );

  const [selectedProject, setSelectedProject] = useState(
    initialSelectedProject || null
  );
  const [loadingProject, setLoadingProject] = useState(false);

  const [title, setTitle] = useState(
    initialSelectedProject?.metadata?.selected_title ||
      initialSelectedProject?.title ||
      ''
  );
  const [description, setDescription] = useState(
    initialSelectedProject?.metadata?.long_description || ''
  );
  const [hashtagsText, setHashtagsText] = useState(
    (initialSelectedProject?.metadata?.hashtags || []).join(' ')
  );
  const [tagsText, setTagsText] = useState(
    (initialSelectedProject?.metadata?.search_tags || []).join(', ')
  );
  const [categoryId, setCategoryId] = useState(
    initialSelectedProject?.metadata?.category_id || '27'
  );
  const [madeForKids, setMadeForKids] = useState(
    Boolean(initialSelectedProject?.metadata?.made_for_kids)
  );
  const [selectedThumbnailId, setSelectedThumbnailId] = useState(() => {
    const activeThumb = (initialSelectedProject?.assets || []).find(
      (a) => a.isActive
    );
    return activeThumb?.id || '';
  });

  const [privacyStatus, setPrivacyStatus] = useState(
    DEFAULT_APP_SETTINGS.defaultPrivacy
  );
  const [publishMode, setPublishMode] = useState('now');
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleTime, setScheduleTime] = useState('');
  const [scheduledTimezone, setScheduledTimezone] = useState(
    defaultTimezone || 'UTC'
  );

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [upgradingAuth, setUpgradingAuth] = useState(false);
  const [retryingJobId, setRetryingJobId] = useState(null);
  const [refreshingJobId, setRefreshingJobId] = useState(null);

  const [activeJob, setActiveJob] = useState(null);
  const [historyItems, setHistoryItems] = useState(initialHistory);
  const [feedback, setFeedback] = useState(null);

  const ytConnected = Boolean(
    initialYouTubeStatus?.connected && initialYouTubeStatus?.channel
  );
  const canPublishToYouTube = Boolean(
    ytConnected && initialYouTubeStatus?.hasUploadPermission
  );

  function hydrateEditorFromProject(project) {
    setSelectedProject(project);
    setTitle(project?.metadata?.selected_title || project?.title || '');
    setDescription(project?.metadata?.long_description || '');
    setHashtagsText((project?.metadata?.hashtags || []).join(' '));
    setTagsText((project?.metadata?.search_tags || []).join(', '));
    setCategoryId(project?.metadata?.category_id || '27');
    setMadeForKids(Boolean(project?.metadata?.made_for_kids));
    const activeThumb =
      (project?.assets || []).find((a) => a.isActive) ||
      (project?.assets || [])[0] ||
      null;
    setSelectedThumbnailId(activeThumb?.id || '');
  }

  async function handleSelectProject(projectId) {
    if (!projectId) return;
    setLoadingProject(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/projects/${projectId}`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: 'error',
          message:
            json?.error?.message || 'Could not load that project right now.',
        });
        return;
      }
      hydrateEditorFromProject(json.data.project);
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Could not load that project right now.',
      });
    } finally {
      setLoadingProject(false);
    }
  }

  async function reloadHistory() {
    try {
      const res = await fetch('/api/publish/history', { cache: 'no-store' });
      const json = await res.json();
      if (res.ok && json?.ok) {
        setHistoryItems(json.data.items || []);
      }
    } catch {
      // Ignore background refresh glitch cleanly
    }
  }

  useEffect(() => {
    if (
      !activeJob ||
      (activeJob.status !== 'Uploading' && activeJob.status !== 'Processing')
    ) {
      return undefined;
    }

    const timer = window.setInterval(async () => {
      try {
        const res = await fetch(
          `/api/publish/jobs/${activeJob.id}?refresh=1`,
          { cache: 'no-store' }
        );
        const json = await res.json();
        if (res.ok && json?.ok && json?.data?.job) {
          const nextJob = json.data.job;
          setActiveJob(nextJob);
          if (nextJob.status !== 'Uploading' && nextJob.status !== 'Processing') {
            reloadHistory();
            router.refresh();
          }
        }
      } catch {
        // Keep polling while job active
      }
    }, 1200);

    return () => window.clearInterval(timer);
  }, [activeJob, router]);

  async function handleApprovePublishingPermission() {
    setUpgradingAuth(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/youtube/oauth/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const json = await res.json();
      if (!res.ok || !json?.ok || !json?.data?.authUrl) {
        setFeedback({
          tone: 'error',
          message:
            json?.error?.message ||
            'Could not start YouTube permission upgrade.',
        });
        setUpgradingAuth(false);
        return;
      }
      window.location.assign(json.data.authUrl);
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Could not reach Creator Studio to approve upload access.',
      });
      setUpgradingAuth(false);
    }
  }

  function buildPayload(modeOverride) {
    return {
      projectId: selectedProject?.id,
      publishMode: modeOverride || publishMode,
      title,
      description,
      hashtags: hashtagsText,
      tags: tagsText,
      categoryId,
      privacyStatus:
        (modeOverride || publishMode) === 'schedule' ? 'private' : privacyStatus,
      madeForKids,
      thumbnailAssetId: selectedThumbnailId || null,
      scheduleDate: (modeOverride || publishMode) === 'schedule' ? scheduleDate : null,
      scheduleTime: (modeOverride || publishMode) === 'schedule' ? scheduleTime : null,
      scheduledTimezone:
        (modeOverride || publishMode) === 'schedule' ? scheduledTimezone : null,
    };
  }

  async function handleSaveDraft() {
    if (!selectedProject?.id) return;
    setSavingDraft(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPayload('draft')),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: 'error',
          message: json?.error?.message || 'Could not save draft details.',
        });
        return;
      }
      setFeedback({
        tone: 'success',
        message: 'Draft details saved locally.',
      });
      router.refresh();
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Could not save draft details right now.',
      });
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleConfirmPublish() {
    if (!selectedProject?.id) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildPayload()),
      });
      const json = await res.json();
      setConfirmOpen(false);

      if (!res.ok || !json?.ok || !json?.data?.job) {
        setFeedback({
          tone: 'error',
          message:
            json?.error?.message || 'Could not start publishing right now.',
        });
        return;
      }

      setActiveJob(json.data.job);
      await reloadHistory();
      router.refresh();
    } catch {
      setConfirmOpen(false);
      setFeedback({
        tone: 'error',
        message: 'Could not start publishing right now.',
      });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRetryJob(jobId) {
    if (!jobId) return;
    setRetryingJobId(jobId);
    setFeedback(null);
    try {
      const res = await fetch(`/api/publish/jobs/${jobId}/retry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok || !json?.data?.job) {
        setFeedback({
          tone: 'error',
          message: json?.error?.message || 'Could not retry this upload.',
        });
        return;
      }
      setActiveJob(json.data.job);
      await reloadHistory();
      router.refresh();
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Could not retry this upload right now.',
      });
    } finally {
      setRetryingJobId(null);
    }
  }

  async function handleRefreshJob(jobId) {
    if (!jobId) return;
    setRefreshingJobId(jobId);
    try {
      const res = await fetch(`/api/publish/jobs/${jobId}?refresh=1`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (res.ok && json?.ok && json?.data?.job) {
        setActiveJob(json.data.job);
        await reloadHistory();
        router.refresh();
      }
    } finally {
      setRefreshingJobId(null);
    }
  }

  const assets = selectedProject?.assets || [];
  const chosenThumb = assets.find((a) => a.id === selectedThumbnailId) || null;
  const combinedTagsChars = tagsText
    .split(',')
    .map((t) => t.trim().replace(/^#+/, ''))
    .filter(Boolean)
    .reduce((acc, item) => acc + item.length, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Publishing Manager
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Review metadata, pick visibility and thumbnail, upload safely to YouTube, and track history.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canPublishToYouTube ? (
            <Badge tone="Connected">
              Ready: {initialYouTubeStatus.channel.channelTitle}
            </Badge>
          ) : ytConnected ? (
            <Badge tone="Scheduled">Publishing permission needed</Badge>
          ) : (
            <Badge tone="Neutral">Channel not connected</Badge>
          )}
        </div>
      </div>

      {/* YouTube Channel & Permission Gate */}
      {!canPublishToYouTube ? (
        <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/80 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <p className="text-sm font-medium text-amber-950">
              {ytConnected
                ? 'Approve video publishing permission'
                : 'Connect your YouTube channel to publish'}
            </p>
            <p className="text-xs text-amber-800">
              {ytConnected
                ? `Your channel "${initialYouTubeStatus.channel.channelTitle}" is currently connected with read-only access. Approve upload permission to publish videos and thumbnails.`
                : 'Connect your YouTube account on Connections before publishing. You can still select a video, review details, and save drafts locally.'}
            </p>
          </div>
          {ytConnected ? (
            <Button
              variant="primary"
              size="sm"
              onClick={handleApprovePublishingPermission}
              loading={upgradingAuth}
            >
              Approve Publishing
            </Button>
          ) : (
            <Link
              href="/integrations"
              className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg bg-red-600 px-3 text-xs font-medium text-white hover:bg-red-700"
            >
              Open Connections
            </Link>
          )}
        </div>
      ) : null}

      {feedback ? (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-lg border px-4 py-3 text-sm ${
            feedback.tone === 'success'
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          {feedback.tone === 'success' ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
          ) : (
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          )}
          <span>{feedback.message}</span>
        </div>
      ) : null}

      {/* Active Upload Progress Tracker */}
      {activeJob ? (
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>{activeJob.publishTitle || 'Video Upload'}</CardTitle>
                <Badge tone={activeJob.historyStatus || activeJob.status}>
                  {activeJob.historyStatus || activeJob.status}
                </Badge>
              </div>
              <CardDescription className="mt-1">
                {activeJob.status === 'Uploading'
                  ? `Uploading your video (${formatBytes(activeJob.bytesUploaded)} of ${formatBytes(activeJob.totalBytes)})...`
                  : activeJob.status === 'Processing'
                    ? 'Video upload finished. Waiting for YouTube processing confirmation before completing.'
                    : activeJob.historyStatus === 'Scheduled'
                      ? 'Your video is uploaded and scheduled on YouTube.'
                      : activeJob.status === 'Published'
                        ? 'Your video upload and confirmation succeeded.'
                        : activeJob.lastErrorMessage || 'Upload interrupted.'}
              </CardDescription>
            </div>
            {(activeJob.status === 'Uploading' || activeJob.status === 'Processing') ? (
              <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
            ) : null}
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-100">
              <div
                className={`h-full transition-all duration-300 ${
                  activeJob.status === 'Failed'
                    ? 'bg-rose-600'
                    : activeJob.status === 'Published'
                      ? 'bg-emerald-600'
                      : 'bg-red-600'
                }`}
                style={{ width: `${activeJob.progressPercent || 0}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600">
              <span className="tabular-nums">
                Transfer: {activeJob.progressPercent || 0}% | Thumbnail: {activeJob.thumbnailStatus}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {activeJob.youtubeUrl ? (
                  <a
                    href={activeJob.youtubeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-red-600 hover:underline"
                  >
                    Open on YouTube
                    <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
                {activeJob.status === 'Processing' ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleRefreshJob(activeJob.id)}
                    loading={refreshingJobId === activeJob.id}
                  >
                    Check status
                  </Button>
                ) : null}
                {activeJob.canRetry ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={() => handleRetryJob(activeJob.id)}
                    loading={retryingJobId === activeJob.id}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {activeJob.youtubeVideoId && activeJob.thumbnailStatus === 'failed'
                      ? 'Retry thumbnail'
                      : 'Retry safely'}
                  </Button>
                ) : null}
              </div>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {videoProjects.length === 0 ? (
        <EmptyState
          icon={Film}
          title="No imported videos ready yet"
          description="Import an MP4 video first to configure metadata, choose a thumbnail, and publish to YouTube."
          action={
            <Link href="/create">
              <Button variant="primary">Import a Video</Button>
            </Link>
          }
        />
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Left column: Video picker & thumbnail picker */}
          <div className="space-y-6 lg:col-span-5">
            <Card>
              <CardHeader>
                <CardTitle>1. Select Video</CardTitle>
                <CardDescription>
                  Choose an imported MP4 from your local library
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <label
                    htmlFor="publish-project-select"
                    className="mb-1.5 block text-sm font-medium text-zinc-800"
                  >
                    Library video
                  </label>
                  <select
                    id="publish-project-select"
                    value={selectedProject?.id || ''}
                    onChange={(e) => handleSelectProject(e.target.value)}
                    disabled={loadingProject || submitting}
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-400 focus:outline-none"
                  >
                    {videoProjects.map((proj) => (
                      <option key={proj.id} value={proj.id}>
                        {proj.title} ({proj.video?.original_filename || 'video.mp4'})
                      </option>
                    ))}
                  </select>
                </div>

                {selectedProject?.video ? (
                  <div className="space-y-3">
                    <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-950">
                      <video
                        key={selectedProject.video.id}
                        src={`/api/videos/${selectedProject.video.id}/stream`}
                        controls
                        preload="metadata"
                        className="max-h-72 w-full object-contain"
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-600 tabular-nums">
                      <span>{selectedProject.video.original_filename}</span>
                      <span>{formatDuration(selectedProject.video.duration_seconds)}</span>
                      <span>
                        {selectedProject.video.width && selectedProject.video.height
                          ? `${selectedProject.video.width}×${selectedProject.video.height}`
                          : 'Resolution pending'}
                      </span>
                      <span>{formatBytes(selectedProject.video.file_size_bytes)}</span>
                    </div>
                  </div>
                ) : null}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-start justify-between gap-2">
                <div>
                  <CardTitle>2. Choose Thumbnail</CardTitle>
                  <CardDescription>
                    Optional custom thumbnail attached after upload completes
                  </CardDescription>
                </div>
                {selectedProject?.id ? (
                  <Link
                    href={`/library/${selectedProject.id}`}
                    className="text-xs font-medium text-red-600 hover:underline shrink-0"
                  >
                    Manage thumbnails
                  </Link>
                ) : null}
              </CardHeader>
              <CardContent className="space-y-3">
                {assets.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-zinc-200 bg-zinc-50 p-4 text-center text-xs text-zinc-600">
                    No thumbnails uploaded for this video yet. Publishing will use YouTube’s auto-selected frame unless you upload one in{' '}
                    <Link
                      href={`/library/${selectedProject?.id || ''}`}
                      className="font-medium text-zinc-900 underline"
                    >
                      Video Details
                    </Link>
                    .
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3">
                    {assets.map((asset) => {
                      const chosen = selectedThumbnailId === asset.id;
                      return (
                        <button
                          key={asset.id}
                          type="button"
                          onClick={() => setSelectedThumbnailId(asset.id)}
                          className={`group overflow-hidden rounded-xl border text-left transition-colors cursor-pointer ${
                            chosen
                              ? 'border-zinc-900 ring-2 ring-zinc-900'
                              : 'border-zinc-200 hover:border-zinc-400'
                          }`}
                        >
                          <div className="aspect-video w-full bg-zinc-100 overflow-hidden">
                            {/* eslint-disable-next-line @next/next/no-img-element */}
                            <img
                              src={`/api/assets/${asset.id}/file`}
                              alt={asset.originalFilename || 'Thumbnail option'}
                              className="h-full w-full object-cover"
                            />
                          </div>
                          <div className="p-2 text-[11px] text-zinc-600 flex items-center justify-between gap-1">
                            <span className="truncate">
                              {asset.width && asset.height
                                ? `${asset.width}×${asset.height}`
                                : 'Custom image'}
                            </span>
                            {chosen ? (
                              <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                            ) : null}
                          </div>
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setSelectedThumbnailId('')}
                      className={`flex flex-col items-center justify-center rounded-xl border p-3 text-xs cursor-pointer ${
                        selectedThumbnailId === ''
                          ? 'border-zinc-900 bg-zinc-900 text-white'
                          : 'border-zinc-200 bg-white text-zinc-600 hover:bg-zinc-50'
                      }`}
                    >
                      <ImageIcon className="mb-1 h-4 w-4" />
                      No custom thumbnail
                    </button>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>

          {/* Right column: Metadata, Visibility & Schedule, Confirm */}
          <div className="space-y-6 lg:col-span-7">
            <Card>
              <CardHeader>
                <CardTitle>3. Video Details</CardTitle>
                <CardDescription>
                  Review or edit title, description, hashtags, tags, category, and audience
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-4">
                <div>
                  <Input
                    id="publish-title"
                    label="Title (required)"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    maxLength={100}
                    placeholder="Enter your YouTube video title"
                  />
                  <p className="mt-1 text-right text-[11px] text-zinc-500 tabular-nums">
                    {title.length} / 100
                  </p>
                </div>

                <div>
                  <Textarea
                    id="publish-description"
                    label="Description"
                    rows={5}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Describe what viewers will learn or experience"
                  />
                  <p className="mt-1 text-right text-[11px] text-zinc-500 tabular-nums">
                    {description.length} / 5000
                  </p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Input
                    id="publish-hashtags"
                    label="Hashtags"
                    value={hashtagsText}
                    onChange={(e) => setHashtagsText(e.target.value)}
                    placeholder="#Shorts #Science #Coding"
                    hint="Separated by spaces or commas"
                  />
                  <div>
                    <Input
                      id="publish-tags"
                      label="Search tags"
                      value={tagsText}
                      onChange={(e) => setTagsText(e.target.value)}
                      placeholder="explainer, tutorial, facts"
                    />
                    <p
                      className={`mt-1 text-[11px] tabular-nums ${
                        combinedTagsChars > 500 ? 'text-rose-600' : 'text-zinc-500'
                      }`}
                    >
                      Comma-separated ({combinedTagsChars} / 500 characters)
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="publish-category"
                      className="mb-1.5 block text-sm font-medium text-zinc-800"
                    >
                      Category
                    </label>
                    <select
                      id="publish-category"
                      value={categoryId}
                      onChange={(e) => setCategoryId(e.target.value)}
                      className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-400 focus:outline-none"
                    >
                      {initialCategories.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.title}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="publish-audience"
                      className="mb-1.5 block text-sm font-medium text-zinc-800"
                    >
                      Audience
                    </label>
                    <select
                      id="publish-audience"
                      value={madeForKids ? 'yes' : 'no'}
                      onChange={(e) => setMadeForKids(e.target.value === 'yes')}
                      className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-400 focus:outline-none"
                    >
                      <option value="no">No, not made for kids</option>
                      <option value="yes">Yes, made for kids</option>
                    </select>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle>4. Visibility &amp; Timing</CardTitle>
                <CardDescription>
                  Defaults to Private. Scheduled uploads stay Private until your chosen release time.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-zinc-200 bg-zinc-50 p-3.5">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="h-4 w-4 text-zinc-600" />
                    <span className="text-sm font-medium text-zinc-900">
                      Release Timing
                    </span>
                  </div>
                  <div className="inline-flex rounded-lg border border-zinc-200 bg-white p-0.5 text-xs">
                    <button
                      type="button"
                      onClick={() => setPublishMode('now')}
                      className={`rounded-md px-3 py-1 font-medium cursor-pointer ${
                        publishMode === 'now'
                          ? 'bg-zinc-900 text-white'
                          : 'text-zinc-600'
                      }`}
                    >
                      Publish Now
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setPublishMode('schedule');
                        setPrivacyStatus('private');
                      }}
                      className={`rounded-md px-3 py-1 font-medium cursor-pointer ${
                        publishMode === 'schedule'
                          ? 'bg-zinc-900 text-white'
                          : 'text-zinc-600'
                      }`}
                    >
                      Schedule
                    </button>
                  </div>
                </div>

                {publishMode === 'schedule' ? (
                  <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4">
                    <div className="grid gap-3 sm:grid-cols-3">
                      <Input
                        id="publish-schedule-date"
                        type="date"
                        label="Date"
                        value={scheduleDate}
                        onChange={(e) => setScheduleDate(e.target.value)}
                      />
                      <Input
                        id="publish-schedule-time"
                        type="time"
                        label="Time"
                        value={scheduleTime}
                        onChange={(e) => setScheduleTime(e.target.value)}
                      />
                      <Input
                        id="publish-schedule-tz"
                        label="Timezone"
                        value={scheduledTimezone}
                        onChange={(e) => setScheduledTimezone(e.target.value)}
                      />
                    </div>
                    <p className="text-xs text-zinc-600">
                      YouTube holds scheduled videos as <strong>Private</strong> until your scheduled date and time arrives.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <p className="text-sm font-medium text-zinc-800">
                      Visibility (defaults to Private)
                    </p>
                    <div className="grid gap-2.5 sm:grid-cols-3">
                      {PRIVACY_OPTIONS.map((opt) => {
                        const selected = privacyStatus === opt.value;
                        return (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => setPrivacyStatus(opt.value)}
                            className={`rounded-xl border p-3 text-left transition-colors cursor-pointer ${
                              selected
                                ? 'border-zinc-900 bg-zinc-900 text-white'
                                : 'border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50'
                            }`}
                          >
                            <p className="text-sm font-medium">{opt.label}</p>
                            <p
                              className={`mt-1 text-xs ${
                                selected ? 'text-zinc-300' : 'text-zinc-500'
                              }`}
                            >
                              {opt.description}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-4">
                  <Button
                    variant="secondary"
                    onClick={handleSaveDraft}
                    loading={savingDraft}
                    disabled={submitting}
                  >
                    <Save className="h-4 w-4" />
                    Save as Draft
                  </Button>

                  <Button
                    variant="primary"
                    onClick={() => setConfirmOpen(true)}
                    disabled={!canPublishToYouTube || submitting || !selectedProject?.video}
                  >
                    <UploadCloud className="h-4 w-4" />
                    {publishMode === 'schedule'
                      ? 'Review & Schedule'
                      : 'Review & Publish'}
                  </Button>
                </div>
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* Publishing History Section */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-zinc-900">
              Recent Publishing History
            </h2>
            <p className="text-xs text-zinc-500">
              Persistent record of uploaded, processing, scheduled, and recoverable videos.
            </p>
          </div>
          <Link
            href="/history"
            className="text-xs font-medium text-red-600 hover:underline"
          >
            View full history
          </Link>
        </div>

        <PublishingHistoryList
          items={historyItems}
          onRetryJob={handleRetryJob}
          onRefreshJob={handleRefreshJob}
          retryingJobId={retryingJobId}
          refreshingJobId={refreshingJobId}
          showFilters={true}
          emptyActionHref={null}
        />
      </div>

      {/* Explicit Confirmation Summary Modal */}
      <Modal
        open={confirmOpen}
        onClose={() => !submitting && setConfirmOpen(false)}
        title="Confirm YouTube Publishing"
        description="Verify your channel, visibility, and timing before starting the upload."
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setConfirmOpen(false)}
              disabled={submitting}
            >
              Back to edit
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleConfirmPublish}
              loading={submitting}
            >
              <ShieldCheck className="h-4 w-4" />
              {publishMode === 'schedule' ? 'Start Scheduled Upload' : 'Confirm & Upload'}
            </Button>
          </>
        }
      >
        <dl className="space-y-2.5 rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500">Video file</dt>
            <dd className="truncate font-medium text-zinc-900">
              {selectedProject?.video?.original_filename || 'MP4 video'} (
              {formatDuration(selectedProject?.video?.duration_seconds)})
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500">Channel</dt>
            <dd className="truncate font-medium text-zinc-900">
              {initialYouTubeStatus?.channel?.channelTitle || 'Connected Channel'}{' '}
              {initialYouTubeStatus?.channel?.channelHandle
                ? `(${initialYouTubeStatus.channel.channelHandle})`
                : ''}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500">Final title</dt>
            <dd className="truncate font-medium text-zinc-900">
              {title.trim() || 'Untitled'}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500">Visibility</dt>
            <dd className="font-medium capitalize text-zinc-900">
              {publishMode === 'schedule' ? 'Private (scheduled release)' : privacyStatus}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500">Audience</dt>
            <dd className="font-medium text-zinc-900">
              {madeForKids ? 'Made for Kids' : 'Not Made for Kids'}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500">Thumbnail</dt>
            <dd className="font-medium text-zinc-900">
              {chosenThumb ? 'Custom thumbnail selected' : 'Auto-generated by YouTube'}
            </dd>
          </div>
          {publishMode === 'schedule' ? (
            <div className="flex justify-between gap-4">
              <dt className="text-zinc-500">Scheduled</dt>
              <dd className="font-medium text-zinc-900">
                {scheduleDate || 'Date missing'} {scheduleTime || ''} ({scheduledTimezone})
              </dd>
            </div>
          ) : null}
        </dl>
      </Modal>
    </div>
  );
}
