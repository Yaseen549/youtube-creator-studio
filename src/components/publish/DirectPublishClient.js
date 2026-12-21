'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  Film,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Pencil,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Upload,
  UploadCloud,
} from 'lucide-react';
import { DEFAULT_APP_SETTINGS, PRIVACY_OPTIONS } from '@/lib/constants';
import {
  formatDuration,
  formatFileSize,
  probeVideoInBrowser,
} from '@/lib/video/clientProbe';
import { classifyVideoFormat } from '@/lib/validation/videoRules';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent } from '@/components/ui/Card';
import { Input, Textarea } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';

const ACCEPTED_VIDEO_EXTENSIONS = ['.mp4', '.mov', '.webm'];

function isSupportedVideoFile(file) {
  if (!file) return false;
  const name = (file.name || '').toLowerCase();
  const mime = (file.type || '').toLowerCase();
  return (
    ACCEPTED_VIDEO_EXTENSIONS.some((ext) => name.endsWith(ext)) ||
    mime === 'video/mp4' ||
    mime === 'application/mp4' ||
    mime === 'video/quicktime' ||
    mime === 'video/webm'
  );
}

export function DirectPublishClient({
  initialYouTubeStatus,
  categories = [],
  aiConfigured = false,
  imageProviderConfigured = false,
  defaultTimezone = DEFAULT_APP_SETTINGS.defaultTimezone,
  maxVideoSizeMb = 512,
}) {
  const videoInputRef = useRef(null);
  const thumbInputRef = useRef(null);

  const [selectedFile, setSelectedFile] = useState(null);
  const [previewUrl, setPreviewUrl] = useState(null);
  const [videoSpecs, setVideoSpecs] = useState(null);
  const [dragActive, setDragActive] = useState(false);

  const [tempSessionId, setTempSessionId] = useState(null);
  const [userNote, setUserNote] = useState('');
  const [showNoteInput, setShowNoteInput] = useState(false);

  const [analyzing, setAnalyzing] = useState(false);
  const [analysisStage, setAnalysisStage] = useState('');
  const [generatedMeta, setGeneratedMeta] = useState(null);

  // Editable metadata (populated automatically by AI; optional manual editing)
  const [editingDetails, setEditingDetails] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [hashtagsText, setHashtagsText] = useState('');
  const [tagsText, setTagsText] = useState('');
  const [categoryId, setCategoryId] = useState('27');
  const [madeForKids, setMadeForKids] = useState(false);

  // Optional thumbnail
  const [thumbFile, setThumbFile] = useState(null);
  const [thumbPreviewUrl, setThumbPreviewUrl] = useState(null);

  // Optional settings (collapsed by default)
  const [showOptionalSettings, setShowOptionalSettings] = useState(false);
  const [privacyStatus, setPrivacyStatus] = useState(
    DEFAULT_APP_SETTINGS.defaultPrivacy
  );
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleTime, setScheduleTime] = useState('');
  const [scheduledTimezone, setScheduledTimezone] = useState(
    defaultTimezone || 'UTC'
  );

  // Action & job state
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [upgradingAuth, setUpgradingAuth] = useState(false);
  const [activeJob, setActiveJob] = useState(null);
  const [feedback, setFeedback] = useState(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const ytConnected = Boolean(
    initialYouTubeStatus?.connected && initialYouTubeStatus?.channel
  );
  const canPublish = Boolean(
    ytConnected && initialYouTubeStatus?.hasUploadPermission
  );

  useEffect(() => {
    return () => {
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      if (thumbPreviewUrl) URL.revokeObjectURL(thumbPreviewUrl);
    };
  }, [previewUrl, thumbPreviewUrl]);

  // Poll real job progress while Uploading or Processing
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
          setActiveJob(json.data.job);
        }
      } catch {
        // Keep polling while transfer/processing is active
      }
    }, 1200);

    return () => window.clearInterval(timer);
  }, [activeJob]);

  async function discardTempSession(idToDelete) {
    if (!idToDelete) return;
    try {
      await fetch(`/api/publish/direct/${idToDelete}`, { method: 'DELETE' });
    } catch {
      // Non-fatal cleanup
    }
  }

  async function handleFileSelected(file) {
    if (!file) return;
    if (!isSupportedVideoFile(file)) {
      setFeedback({
        tone: 'error',
        message: 'Please choose an MP4, MOV, or WebM video file.',
      });
      return;
    }
    if (file.size <= 0) {
      setFeedback({
        tone: 'error',
        message: 'The selected video file appears to be empty.',
      });
      return;
    }
    if (file.size > maxVideoSizeMb * 1024 * 1024) {
      setFeedback({
        tone: 'error',
        message: `This video exceeds the ${maxVideoSizeMb} MB limit. Try a smaller export.`,
      });
      return;
    }

    if (tempSessionId) {
      void discardTempSession(tempSessionId);
      setTempSessionId(null);
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (thumbPreviewUrl) {
      URL.revokeObjectURL(thumbPreviewUrl);
      setThumbPreviewUrl(null);
    }

    const nextUrl = URL.createObjectURL(file);
    setSelectedFile(file);
    setPreviewUrl(nextUrl);
    setThumbFile(null);
    setGeneratedMeta(null);
    setActiveJob(null);
    setFeedback(null);
    setEditingDetails(false);
    setTitle('');
    setDescription('');
    setHashtagsText('');
    setTagsText('');
    setCategoryId('27');
    setMadeForKids(false);

    const probed = await probeVideoInBrowser(nextUrl);
    const formatInfo = classifyVideoFormat({
      width: probed.width,
      height: probed.height,
      durationSeconds: probed.durationSeconds,
    });
    setVideoSpecs({
      durationSeconds: probed.durationSeconds,
      width: probed.width,
      height: probed.height,
      aspectRatio: formatInfo.aspectRatio,
      videoFormat: formatInfo.videoFormat,
      formatLabel:
        formatInfo.videoFormat === 'shorts'
          ? 'Short'
          : formatInfo.videoFormat === 'square'
            ? 'Square'
            : 'Video',
    });
  }

  function handleClearVideo() {
    if (tempSessionId && (!activeJob || activeJob.status === 'Failed')) {
      void discardTempSession(tempSessionId);
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    if (thumbPreviewUrl) URL.revokeObjectURL(thumbPreviewUrl);
    setSelectedFile(null);
    setPreviewUrl(null);
    setVideoSpecs(null);
    setTempSessionId(null);
    setGeneratedMeta(null);
    setThumbFile(null);
    setThumbPreviewUrl(null);
    setActiveJob(null);
    setFeedback(null);
    setEditingDetails(false);
    setUserNote('');
    setTitle('');
    setDescription('');
    setHashtagsText('');
    setTagsText('');
    setCategoryId('27');
    setMadeForKids(false);
    setScheduleEnabled(false);
    setScheduleDate('');
    setScheduleTime('');
    setPrivacyStatus(DEFAULT_APP_SETTINGS.defaultPrivacy);
    if (videoInputRef.current) videoInputRef.current.value = '';
    if (thumbInputRef.current) thumbInputRef.current.value = '';
  }

  function handleThumbnailPicked(file) {
    if (!file) return;
    const lower = (file.name || '').toLowerCase();
    if (!lower.endsWith('.jpg') && !lower.endsWith('.jpeg') && !lower.endsWith('.png')) {
      setFeedback({
        tone: 'error',
        message: 'Please select a JPG or PNG thumbnail image.',
      });
      return;
    }
    if (thumbPreviewUrl) URL.revokeObjectURL(thumbPreviewUrl);
    setThumbFile(file);
    setThumbPreviewUrl(URL.createObjectURL(file));
    setFeedback(null);
  }

  async function handleGenerateDetails() {
    if (!selectedFile) return;
    setAnalyzing(true);
    setFeedback(null);
    setAnalysisStage(
      tempSessionId
        ? 'AI is watching your video and writing details...'
        : 'Preparing your video for AI analysis...'
    );

    try {
      const formData = new FormData();
      if (tempSessionId) {
        formData.append('sessionId', tempSessionId);
      } else {
        formData.append('video', selectedFile);
      }
      if (videoSpecs?.durationSeconds) {
        formData.append('durationSeconds', String(videoSpecs.durationSeconds));
      }
      if (videoSpecs?.width) {
        formData.append('width', String(videoSpecs.width));
      }
      if (videoSpecs?.height) {
        formData.append('height', String(videoSpecs.height));
      }
      if (videoSpecs?.aspectRatio) {
        formData.append('aspectRatio', videoSpecs.aspectRatio);
      }
      if (videoSpecs?.videoFormat) {
        formData.append('videoFormat', videoSpecs.videoFormat);
      }
      if (userNote.trim()) {
        formData.append('userNote', userNote.trim());
      }

      const stageTimer = window.setTimeout(() => {
        setAnalysisStage('AI is analysing video frames and audio...');
      }, 2200);

      let res;
      try {
        res = await fetch('/api/publish/direct/analyze', {
          method: 'POST',
          body: formData,
        });
      } finally {
        window.clearTimeout(stageTimer);
      }

      const json = await res.json();
      if (json?.data?.sessionId) {
        setTempSessionId(json.data.sessionId);
      } else if (json?.error?.code === 'TEMP_SESSION_NOT_FOUND') {
        setTempSessionId(null);
      }

      if (!res.ok || !json?.ok || !json?.data?.metadata) {
        setFeedback({
          tone: 'error',
          message:
            json?.error?.message ||
            'Could not generate details automatically. You can try again or enter a title manually.',
        });
        if (!aiConfigured) {
          setEditingDetails(true);
        }
        return;
      }

      const meta = json.data.metadata;
      setGeneratedMeta(meta);
      setTitle(meta.title || '');
      setDescription(meta.description || '');
      setHashtagsText((meta.hashtags || []).join(' '));
      setTagsText((meta.tags || []).join(', '));
      setCategoryId(meta.categoryId || '27');
      setMadeForKids(Boolean(meta.madeForKids));
      setEditingDetails(false);
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Could not reach Creator Studio for AI analysis. Please try again.',
      });
    } finally {
      setAnalyzing(false);
      setAnalysisStage('');
    }
  }

  async function handleApprovePublishing() {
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
            json?.error?.message || 'Could not start YouTube connection right now.',
        });
        setUpgradingAuth(false);
        return;
      }
      window.location.assign(json.data.authUrl);
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Could not reach Creator Studio to connect YouTube.',
      });
      setUpgradingAuth(false);
    }
  }

  function handleOpenConfirm() {
    if (!selectedFile) return;
    if (!title.trim()) {
      setEditingDetails(true);
      setFeedback({
        tone: 'error',
        message:
          'Generate YouTube details with AI or enter a title before publishing.',
      });
      return;
    }
    if (scheduleEnabled && (!scheduleDate || !scheduleTime)) {
      setShowOptionalSettings(true);
      setFeedback({
        tone: 'error',
        message: 'Select a future date and time for your scheduled release.',
      });
      return;
    }
    setFeedback(null);
    setConfirmOpen(true);
  }

  async function handleConfirmPublish() {
    if (!selectedFile) return;
    setPublishing(true);
    setFeedback(null);

    try {
      const publishMeta = {
        publishMode: scheduleEnabled ? 'schedule' : 'now',
        title: title.trim(),
        description,
        hashtags: hashtagsText,
        tags: tagsText,
        categoryId,
        privacyStatus: scheduleEnabled ? 'private' : privacyStatus,
        madeForKids,
        scheduleDate: scheduleEnabled ? scheduleDate : null,
        scheduleTime: scheduleEnabled ? scheduleTime : null,
        scheduledTimezone: scheduleEnabled ? scheduledTimezone : null,
      };

      const formData = new FormData();
      if (tempSessionId) {
        formData.append('sessionId', tempSessionId);
      } else {
        formData.append('video', selectedFile);
      }
      if (thumbFile) {
        formData.append('thumbnail', thumbFile);
      }
      formData.append('metadata', JSON.stringify(publishMeta));

      const res = await fetch('/api/publish/direct/publish', {
        method: 'POST',
        body: formData,
      });
      const json = await res.json();
      setConfirmOpen(false);

      if (json?.data?.sessionId) {
        setTempSessionId(json.data.sessionId);
      }

      if (!res.ok || !json?.ok || !json?.data?.job) {
        setFeedback({
          tone: 'error',
          message:
            json?.error?.message ||
            'Could not start publishing to YouTube. Please try again.',
        });
        return;
      }

      setActiveJob(json.data.job);
    } catch {
      setConfirmOpen(false);
      setFeedback({
        tone: 'error',
        message: 'Something went wrong while starting your YouTube upload.',
      });
    } finally {
      setPublishing(false);
    }
  }

  async function handleRetry() {
    if (!activeJob?.id) return;
    setRetrying(true);
    setFeedback(null);
    try {
      const res = await fetch(`/api/publish/jobs/${activeJob.id}/retry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok || !json?.data?.job) {
        setFeedback({
          tone: 'error',
          message: json?.error?.message || 'Could not retry publishing right now.',
        });
        return;
      }
      setActiveJob(json.data.job);
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Could not reach Creator Studio to retry.',
      });
    } finally {
      setRetrying(false);
    }
  }

  async function handleCopyUrl(url) {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      setCopiedUrl(false);
    }
  }

  const resolvedCategoryName =
    categories.find((c) => c.id === categoryId)?.title ||
    generatedMeta?.categoryName ||
    'Education';

  const isCompleted =
    activeJob &&
    (activeJob.status === 'Published' ||
      activeJob.historyStatus === 'Scheduled');

  return (
    <div className="mx-auto max-w-3xl space-y-6 pb-10">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Publish Video
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Choose a video, generate everything with AI, and publish straight to YouTube.
          </p>
        </div>

        {canPublish ? (
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
            <span className="truncate max-w-[180px]">
              {initialYouTubeStatus.channel.channelTitle}
            </span>
          </div>
        ) : (
          <Badge tone={ytConnected ? 'Scheduled' : 'Neutral'}>
            {ytConnected ? 'Approve upload access' : 'YouTube not connected'}
          </Badge>
        )}
      </div>

      {/* Compact YouTube Connection Notice when needed */}
      {!canPublish ? (
        <div className="flex flex-col gap-3 rounded-xl border border-amber-200 bg-amber-50/80 p-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-xs text-amber-900">
            {ytConnected
              ? `Your channel "${initialYouTubeStatus.channel.channelTitle}" needs upload permission before publishing.`
              : 'Connect your YouTube account before publishing. You can still pick a video and generate details now.'}
          </p>
          {ytConnected ? (
            <Button
              size="sm"
              onClick={handleApprovePublishing}
              loading={upgradingAuth}
            >
              Approve Publishing
            </Button>
          ) : (
            <Link
              href="/integrations"
              className="inline-flex h-8 shrink-0 items-center justify-center rounded-lg bg-red-600 px-3 text-xs font-medium text-white hover:bg-red-700"
            >
              Connect YouTube
            </Link>
          )}
        </div>
      ) : null}

      {/* Feedback Banner */}
      {feedback ? (
        <div
          role="status"
          className={`flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm ${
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

      {/* Success / Upload Progress State */}
      {activeJob ? (
        <Card>
          <CardContent className="space-y-4 p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-base font-semibold text-zinc-900">
                    {activeJob.publishTitle || selectedFile?.name || 'Video Upload'}
                  </h2>
                  <Badge tone={activeJob.historyStatus || activeJob.status}>
                    {activeJob.historyStatus || activeJob.status}
                  </Badge>
                </div>
                <p className="text-sm text-zinc-600">
                  {activeJob.status === 'Uploading'
                    ? `Uploading directly to YouTube (${formatFileSize(activeJob.bytesUploaded)} of ${formatFileSize(activeJob.totalBytes)})...`
                    : activeJob.status === 'Processing'
                      ? 'Upload received. Waiting for YouTube to confirm processing...'
                      : activeJob.historyStatus === 'Scheduled'
                        ? 'Your video is uploaded and scheduled on YouTube.'
                        : activeJob.status === 'Published'
                          ? 'Your video is published on YouTube.'
                          : activeJob.lastErrorMessage || 'Publishing paused due to an error.'}
                </p>
              </div>
              {activeJob.status === 'Uploading' || activeJob.status === 'Processing' ? (
                <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
              ) : isCompleted ? (
                <CheckCircle2 className="h-6 w-6 text-emerald-600" />
              ) : null}
            </div>

            <div className="h-2.5 w-full overflow-hidden rounded-full bg-zinc-100">
              <div
                className={`h-full transition-all duration-300 ${
                  activeJob.status === 'Failed'
                    ? 'bg-rose-600'
                    : isCompleted
                      ? 'bg-emerald-600'
                      : 'bg-red-600'
                }`}
                style={{ width: `${activeJob.progressPercent || 0}%` }}
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-zinc-500">
              <span className="tabular-nums">
                Transfer: {activeJob.progressPercent || 0}% · Thumbnail: {activeJob.thumbnailStatus}
              </span>
              <div className="flex flex-wrap items-center gap-2">
                {activeJob.youtubeUrl ? (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleCopyUrl(activeJob.youtubeUrl)}
                    >
                      {copiedUrl ? (
                        <Check className="h-3.5 w-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                      {copiedUrl ? 'Copied' : 'Copy link'}
                    </Button>
                    <a
                      href={activeJob.youtubeUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-xs font-medium text-white hover:bg-red-700"
                    >
                      Watch on YouTube
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>
                  </>
                ) : null}

                {activeJob.canRetry ? (
                  <Button
                    variant="primary"
                    size="sm"
                    onClick={handleRetry}
                    loading={retrying}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    {activeJob.youtubeVideoId && activeJob.thumbnailStatus === 'failed'
                      ? 'Retry thumbnail'
                      : 'Retry safely'}
                  </Button>
                ) : null}
              </div>
            </div>

            {isCompleted ? (
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 pt-4">
                <span className="text-xs text-zinc-500">
                  Temporary files have been cleaned up automatically.
                </span>
                <Button variant="secondary" size="sm" onClick={handleClearVideo}>
                  Publish another video
                </Button>
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* Main One-Click Flow */}
      {!isCompleted ? (
        <>
          {/* 1. Video Picker / Preview */}
          <Card>
            <CardContent className="p-6">
              <input
                id="direct-video-file-input"
                ref={videoInputRef}
                type="file"
                accept="video/*,.mp4,.mov,.webm"
                className="hidden"
                onChange={(e) => {
                  const picked = e.target.files?.[0];
                  e.target.value = '';
                  if (picked) {
                    handleFileSelected(picked);
                  }
                }}
              />

              {!selectedFile ? (
                <div
                  role="button"
                  tabIndex={0}
                  onClick={() => videoInputRef.current?.click()}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      videoInputRef.current?.click();
                    }
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDragActive(false);
                    handleFileSelected(e.dataTransfer.files?.[0]);
                  }}
                  className={`flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-14 text-center transition-colors cursor-pointer ${
                    dragActive
                      ? 'border-red-500 bg-red-50/40'
                      : 'border-zinc-200 bg-zinc-50/60 hover:border-zinc-300 hover:bg-zinc-50'
                  }`}
                >
                  <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-white border border-zinc-200 text-zinc-700 shadow-2xs">
                    <Film className="h-6 w-6" />
                  </div>
                  <h2 className="text-base font-semibold text-zinc-900">
                    Select a video from your computer
                  </h2>
                  <p className="mt-1.5 max-w-sm text-sm text-zinc-500">
                    Drag and drop or click here to choose an MP4, MOV, or WebM video. Nothing is saved permanently to your studio library.
                  </p>
                  <label
                    htmlFor="direct-video-file-input"
                    onClick={(e) => e.stopPropagation()}
                    className="mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-red-600 px-5 text-sm font-medium text-white shadow-xs hover:bg-red-700 cursor-pointer"
                  >
                    <Upload className="h-4 w-4" />
                    Choose Video
                  </label>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-950">
                    <video
                      src={previewUrl || undefined}
                      controls
                      preload="metadata"
                      className="max-h-80 w-full object-contain"
                    />
                  </div>

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate text-sm font-semibold text-zinc-900">
                          {selectedFile.name}
                        </p>
                        {videoSpecs?.formatLabel ? (
                          <Badge tone="Neutral">{videoSpecs.formatLabel}</Badge>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-xs text-zinc-500 tabular-nums">
                        {formatFileSize(selectedFile.size)}
                        {videoSpecs?.durationSeconds
                          ? ` · ${formatDuration(videoSpecs.durationSeconds)}`
                          : ''}
                        {videoSpecs?.width && videoSpecs?.height
                          ? ` · ${videoSpecs.width}×${videoSpecs.height}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={analyzing || publishing}
                        onClick={() => videoInputRef.current?.click()}
                      >
                        Change video
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={analyzing || publishing}
                        onClick={handleClearVideo}
                        aria-label="Remove selected video"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </CardContent>
          </Card>

          {/* 2. Generate Everything with AI */}
          {selectedFile ? (
            <div className="space-y-3">
              <div className="flex flex-col items-center gap-2.5">
                <Button
                  size="lg"
                  className="w-full sm:w-auto sm:min-w-[280px]"
                  onClick={handleGenerateDetails}
                  loading={analyzing}
                  disabled={publishing}
                >
                  <Sparkles className="h-4 w-4" />
                  {generatedMeta
                    ? 'Regenerate YouTube Details'
                    : 'Generate YouTube Details'}
                </Button>

                {analyzing && analysisStage ? (
                  <p className="text-xs font-medium text-zinc-600">{analysisStage}</p>
                ) : !aiConfigured ? (
                  <p className="text-xs text-amber-700">
                    AI setup required on the server to analyse videos automatically. You can still enter a title below and publish.
                  </p>
                ) : (
                  <button
                    type="button"
                    onClick={() => setShowNoteInput((prev) => !prev)}
                    className="text-xs text-zinc-500 hover:text-zinc-800 cursor-pointer"
                  >
                    {showNoteInput
                      ? 'Hide optional note'
                      : '+ Add optional context note for AI'}
                  </button>
                )}
              </div>

              {showNoteInput ? (
                <div className="mx-auto max-w-xl">
                  <Input
                    id="direct-user-note"
                    value={userNote}
                    onChange={(e) => setUserNote(e.target.value)}
                    placeholder="Optional hint (e.g., This is a fan theory, not official canon)"
                  />
                </div>
              ) : null}
            </div>
          ) : null}

          {/* 3. Generated Metadata Preview (with optional editing) */}
          {selectedFile && (generatedMeta || editingDetails || title) ? (
            <Card>
              <CardContent className="space-y-5 p-6">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-3">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-900">
                      {generatedMeta ? 'AI-Generated YouTube Details' : 'Video Details'}
                    </h2>
                    {generatedMeta?.contentSummary ? (
                      <p className="mt-0.5 text-xs text-zinc-500">
                        Observed in your video: {generatedMeta.contentSummary}
                      </p>
                    ) : null}
                  </div>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setEditingDetails((prev) => !prev)}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    {editingDetails ? 'Done editing' : 'Edit details'}
                  </Button>
                </div>

                {generatedMeta?.needsVerification ? (
                  <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                    <span>Review note: {generatedMeta.needsVerification}</span>
                  </div>
                ) : null}

                {editingDetails ? (
                  <div className="space-y-4">
                    <div>
                      <Input
                        id="direct-title"
                        label="Title"
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        maxLength={100}
                        placeholder="Enter video title"
                      />
                      <p className="mt-1 text-right text-[11px] text-zinc-500 tabular-nums">
                        {title.length} / 100
                      </p>
                    </div>
                    <Textarea
                      id="direct-description"
                      label="Description"
                      rows={4}
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                      placeholder="Write a clear video description"
                    />
                    <div className="grid gap-4 sm:grid-cols-2">
                      <Input
                        id="direct-hashtags"
                        label="Hashtags"
                        value={hashtagsText}
                        onChange={(e) => setHashtagsText(e.target.value)}
                        placeholder="#Shorts #Topic"
                      />
                      <Input
                        id="direct-tags"
                        label="Search tags"
                        value={tagsText}
                        onChange={(e) => setTagsText(e.target.value)}
                        placeholder="comma, separated, tags"
                      />
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label
                          htmlFor="direct-category"
                          className="mb-1.5 block text-sm font-medium text-zinc-800"
                        >
                          Category
                        </label>
                        <select
                          id="direct-category"
                          value={categoryId}
                          onChange={(e) => setCategoryId(e.target.value)}
                          className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-400 focus:outline-none"
                        >
                          {categories.map((cat) => (
                            <option key={cat.id} value={cat.id}>
                              {cat.title}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label
                          htmlFor="direct-audience"
                          className="mb-1.5 block text-sm font-medium text-zinc-800"
                        >
                          Audience
                        </label>
                        <select
                          id="direct-audience"
                          value={madeForKids ? 'yes' : 'no'}
                          onChange={(e) => setMadeForKids(e.target.value === 'yes')}
                          className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-zinc-400 focus:outline-none"
                        >
                          <option value="no">Not Made for Kids</option>
                          <option value="yes">Made for Kids</option>
                        </select>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                        Title
                      </p>
                      <p className="mt-1 text-base font-semibold text-zinc-900">
                        {title || 'Untitled video'}
                      </p>
                      {generatedMeta?.alternateTitles?.length > 0 ? (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {generatedMeta.alternateTitles.map((alt) => (
                            <button
                              key={alt}
                              type="button"
                              onClick={() => setTitle(alt)}
                              className={`rounded-full border px-2.5 py-0.5 text-xs transition-colors cursor-pointer ${
                                title === alt
                                  ? 'border-zinc-900 bg-zinc-900 text-white'
                                  : 'border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100'
                              }`}
                            >
                              {alt}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>

                    {description ? (
                      <div>
                        <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                          Description
                        </p>
                        <p className="mt-1 whitespace-pre-line text-sm text-zinc-700">
                          {description}
                        </p>
                      </div>
                    ) : null}

                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                          Hashtags &amp; Tags
                        </p>
                        <p className="mt-1 text-xs font-medium text-sky-700">
                          {hashtagsText || 'None yet'}
                        </p>
                        {tagsText ? (
                          <p className="mt-1 text-xs text-zinc-600">{tagsText}</p>
                        ) : null}
                      </div>

                      <div className="space-y-1.5">
                        <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                          Category &amp; Audience
                        </p>
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <Badge tone="Neutral">{resolvedCategoryName}</Badge>
                          <Badge tone="Neutral">
                            {madeForKids ? 'Made for Kids' : 'Not Made for Kids'}
                          </Badge>
                        </div>
                        {generatedMeta?.audienceReason ? (
                          <p className="text-xs text-zinc-500">
                            {generatedMeta.audienceReason}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    {generatedMeta?.pinnedComment ? (
                      <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-medium text-zinc-700">
                          <MessageSquare className="h-3.5 w-3.5 text-zinc-400" />
                          Suggested pinned comment
                        </span>
                        <p className="mt-1 text-zinc-600">
                          {generatedMeta.pinnedComment}
                        </p>
                      </div>
                    ) : null}
                  </div>
                )}

                {/* Thumbnail Suggestion & Optional Image Picker */}
                <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 space-y-3">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="space-y-1 min-w-0">
                      <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-800">
                        <ImageIcon className="h-3.5 w-3.5 text-zinc-500" />
                        Optional Custom Thumbnail
                      </p>
                      {generatedMeta?.thumbnailText || generatedMeta?.thumbnailConcept ? (
                        <p className="text-xs text-zinc-600">
                          {generatedMeta.thumbnailText ? (
                            <strong>“{generatedMeta.thumbnailText}” — </strong>
                          ) : null}
                          {generatedMeta.thumbnailConcept}
                        </p>
                      ) : null}
                      {!imageProviderConfigured ? (
                        <p className="text-[11px] text-zinc-500">
                          Automatic thumbnail generation is not set up yet. You can optionally pick a JPG or PNG image below, or publish now using YouTube’s auto-selected frame.
                        </p>
                      ) : null}
                    </div>

                    <div className="shrink-0">
                      <input
                        ref={thumbInputRef}
                        type="file"
                        accept="image/jpeg,image/png,.jpg,.jpeg,.png"
                        className="sr-only"
                        onChange={(e) => handleThumbnailPicked(e.target.files?.[0])}
                      />
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => thumbInputRef.current?.click()}
                      >
                        {thumbFile ? 'Replace image' : 'Pick thumbnail'}
                      </Button>
                    </div>
                  </div>

                  {thumbPreviewUrl ? (
                    <div className="flex items-center gap-3 pt-1">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={thumbPreviewUrl}
                        alt="Selected thumbnail preview"
                        className="h-14 w-24 rounded-lg border border-zinc-200 object-cover bg-white"
                      />
                      <div className="min-w-0 flex-1 text-xs text-zinc-600">
                        <p className="truncate font-medium text-zinc-800">
                          {thumbFile?.name}
                        </p>
                        <button
                          type="button"
                          onClick={() => {
                            URL.revokeObjectURL(thumbPreviewUrl);
                            setThumbPreviewUrl(null);
                            setThumbFile(null);
                            if (thumbInputRef.current) thumbInputRef.current.value = '';
                          }}
                          className="mt-0.5 text-rose-600 hover:underline cursor-pointer"
                        >
                          Remove thumbnail
                        </button>
                      </div>
                    </div>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ) : null}

          {/* 4. Optional Settings (Collapsed by default) + One-Click Publish Button */}
          {selectedFile ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-zinc-200 bg-white">
                <button
                  type="button"
                  onClick={() => setShowOptionalSettings((prev) => !prev)}
                  className="flex w-full items-center justify-between px-4 py-3 text-left text-xs text-zinc-700 hover:bg-zinc-50 rounded-xl cursor-pointer"
                >
                  <span>
                    Optional settings:{' '}
                    <strong className="font-medium capitalize text-zinc-900">
                      {scheduleEnabled ? 'Private (scheduled)' : privacyStatus}
                    </strong>
                    {' · '}
                    {scheduleEnabled
                      ? `${scheduleDate || 'Date needed'} ${scheduleTime || ''} (${scheduledTimezone})`
                      : 'Publish immediately'}
                  </span>
                  {showOptionalSettings ? (
                    <ChevronUp className="h-4 w-4 text-zinc-400" />
                  ) : (
                    <ChevronDown className="h-4 w-4 text-zinc-400" />
                  )}
                </button>

                {showOptionalSettings ? (
                  <div className="space-y-4 border-t border-zinc-100 px-4 py-4">
                    <div className="space-y-2">
                      <p className="text-xs font-medium text-zinc-700">
                        Visibility (defaults to Private)
                      </p>
                      <div className="grid gap-2 sm:grid-cols-3">
                        {PRIVACY_OPTIONS.map((opt) => {
                          const selected =
                            !scheduleEnabled && privacyStatus === opt.value;
                          return (
                            <button
                              key={opt.value}
                              type="button"
                              disabled={scheduleEnabled}
                              onClick={() => setPrivacyStatus(opt.value)}
                              className={`rounded-lg border p-2.5 text-left text-xs transition-colors cursor-pointer disabled:opacity-50 ${
                                selected
                                  ? 'border-zinc-900 bg-zinc-900 text-white'
                                  : 'border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50'
                              }`}
                            >
                              <p className="font-medium">{opt.label}</p>
                              <p
                                className={`mt-0.5 text-[11px] ${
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

                    <div className="space-y-3 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5">
                      <label className="flex items-center gap-2 text-xs font-medium text-zinc-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={scheduleEnabled}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setScheduleEnabled(checked);
                            if (checked) setPrivacyStatus('private');
                          }}
                          className="h-4 w-4 rounded border-zinc-300"
                        />
                        <CalendarClock className="h-3.5 w-3.5 text-zinc-500" />
                        Schedule for a future date and time (keeps video Private until release)
                      </label>

                      {scheduleEnabled ? (
                        <div className="grid gap-3 sm:grid-cols-3">
                          <Input
                            id="direct-schedule-date"
                            type="date"
                            label="Date"
                            value={scheduleDate}
                            onChange={(e) => setScheduleDate(e.target.value)}
                          />
                          <Input
                            id="direct-schedule-time"
                            type="time"
                            label="Time"
                            value={scheduleTime}
                            onChange={(e) => setScheduleTime(e.target.value)}
                          />
                          <Input
                            id="direct-schedule-tz"
                            label="Timezone"
                            value={scheduledTimezone}
                            onChange={(e) => setScheduledTimezone(e.target.value)}
                          />
                        </div>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </div>

              <div className="flex flex-col items-center gap-2 pt-1">
                <Button
                  size="lg"
                  className="w-full sm:w-auto sm:min-w-[280px]"
                  onClick={handleOpenConfirm}
                  disabled={!canPublish || analyzing || publishing}
                  loading={publishing}
                >
                  <UploadCloud className="h-4 w-4" />
                  {scheduleEnabled ? 'Schedule on YouTube' : 'Publish to YouTube'}
                </Button>

                {!generatedMeta && !title && !editingDetails ? (
                  <button
                    type="button"
                    onClick={() => setEditingDetails(true)}
                    className="text-xs text-zinc-500 hover:text-zinc-800 cursor-pointer"
                  >
                    Or enter title manually without AI
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {/* Quiet Footer Links */}
      <div className="flex flex-wrap items-center justify-center gap-4 pt-4 text-xs text-zinc-500">
        <Link href="/history" className="hover:text-zinc-900 hover:underline">
          View Publishing History
        </Link>
        <span>·</span>
        <Link href="/create" className="hover:text-zinc-900 hover:underline">
          Open full Create Video workspace
        </Link>
      </div>

      {/* Compact Confirmation Summary Modal */}
      <Modal
        open={confirmOpen}
        onClose={() => !publishing && setConfirmOpen(false)}
        title="Ready to publish to YouTube?"
        description="Double-check these key details before uploading begins."
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setConfirmOpen(false)}
              disabled={publishing}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={handleConfirmPublish}
              loading={publishing}
            >
              <ShieldCheck className="h-4 w-4" />
              {scheduleEnabled ? 'Confirm & Schedule' : 'Confirm & Publish'}
            </Button>
          </>
        }
      >
        <dl className="space-y-2.5 rounded-lg border border-zinc-200 bg-zinc-50 p-4 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500">Video</dt>
            <dd className="truncate font-medium text-zinc-900">
              {selectedFile?.name}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500">Channel</dt>
            <dd className="truncate font-medium text-zinc-900">
              {initialYouTubeStatus?.channel?.channelTitle || 'Connected channel'}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500">Title</dt>
            <dd className="truncate font-medium text-zinc-900">
              {title.trim() || 'Untitled'}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500">Visibility</dt>
            <dd className="font-medium capitalize text-zinc-900">
              {scheduleEnabled ? 'Private (scheduled)' : privacyStatus}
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
              {thumbFile ? thumbFile.name : 'Auto-selected by YouTube'}
            </dd>
          </div>
          {scheduleEnabled ? (
            <div className="flex justify-between gap-4">
              <dt className="text-zinc-500">Scheduled</dt>
              <dd className="font-medium text-zinc-900">
                {scheduleDate} {scheduleTime} ({scheduledTimezone})
              </dd>
            </div>
          ) : null}
        </dl>
      </Modal>
    </div>
  );
}
