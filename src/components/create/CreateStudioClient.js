'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CalendarClock, ExternalLink, Lock, Save, UploadCloud } from 'lucide-react';
import {
  DEFAULT_APP_SETTINGS,
  PRIVACY_OPTIONS,
  WORKFLOW_STEPS,
} from '@/lib/constants';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ConfirmDialog } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { MetadataWorkspace } from '@/components/metadata/MetadataWorkspace';
import { ThumbnailStudio } from '@/components/thumbnail/ThumbnailStudio';
import { VideoImportWorkspace } from '@/components/video/VideoImportWorkspace';

export function CreateStudioClient({
  initialProject = null,
  aiConfigured = false,
  imageProviderConfigured = false,
  youtubeStatus = { connected: false, hasUploadPermission: false, channel: null },
  defaultTimezone = DEFAULT_APP_SETTINGS.defaultTimezone,
}) {
  const router = useRouter();
  const { notify } = useToast();
  const [activeProject, setActiveProject] = useState(initialProject);
  const [confirmTitle, setConfirmTitle] = useState(
    initialProject?.metadata?.selected_title || initialProject?.title || ''
  );
  const [privacy, setPrivacy] = useState(DEFAULT_APP_SETTINGS.defaultPrivacy);
  const [publishMode, setPublishMode] = useState('now');
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleTime, setScheduleTime] = useState('');
  const [timezone, setTimezone] = useState(
    defaultTimezone || DEFAULT_APP_SETTINGS.defaultTimezone
  );
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [publishedJob, setPublishedJob] = useState(null);

  const canPublish = Boolean(
    youtubeStatus?.connected && youtubeStatus?.hasUploadPermission
  );

  async function handleSaveDraft() {
    if (!activeProject?.id) {
      notify({
        title: 'Import a video first',
        message: 'Select and import an MP4 video before saving a publishing draft.',
        tone: 'error',
      });
      return;
    }
    setSavingDraft(true);
    try {
      const meta = activeProject.metadata || {};
      const res = await fetch('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: activeProject.id,
          publishMode: 'draft',
          title: confirmTitle || meta.selected_title || activeProject.title,
          description: meta.long_description || '',
          hashtags: meta.hashtags || [],
          tags: meta.search_tags || [],
          categoryId: meta.category_id || '27',
          privacyStatus: privacy,
          madeForKids: Boolean(meta.made_for_kids),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        notify({
          title: 'Could not save draft',
          message: json?.error?.message || 'Please check the video title and try again.',
          tone: 'error',
        });
        return;
      }
      notify({
        title: 'Draft saved',
        message: 'Your video details and publishing draft are saved.',
        tone: 'success',
      });
      router.refresh();
    } finally {
      setSavingDraft(false);
    }
  }

  async function handleStartPublishing() {
    if (!activeProject?.id) return;
    setPublishing(true);
    try {
      const meta = activeProject.metadata || {};
      const activeThumb =
        (activeProject.assets || []).find((a) => a.isActive) ||
        (activeProject.assets || [])[0] ||
        null;

      const res = await fetch('/api/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: activeProject.id,
          publishMode,
          title: confirmTitle || meta.selected_title || activeProject.title,
          description: meta.long_description || '',
          hashtags: meta.hashtags || [],
          tags: meta.search_tags || [],
          categoryId: meta.category_id || '27',
          privacyStatus: publishMode === 'schedule' ? 'private' : privacy,
          madeForKids: Boolean(meta.made_for_kids),
          thumbnailAssetId: activeThumb?.id || null,
          scheduleDate: publishMode === 'schedule' ? scheduleDate : null,
          scheduleTime: publishMode === 'schedule' ? scheduleTime : null,
          scheduledTimezone: publishMode === 'schedule' ? timezone : null,
        }),
      });
      const json = await res.json();
      setConfirmOpen(false);
      if (!res.ok || !json?.ok || !json?.data?.job) {
        notify({
          title: 'Could not start upload',
          message: json?.error?.message || 'Review your settings and try again.',
          tone: 'error',
        });
        return;
      }
      setPublishedJob(json.data.job);
      notify({
        title: 'Upload started',
        message: 'Open Publishing Manager or Publishing History to watch live progress.',
        tone: 'info',
      });
      router.refresh();
    } finally {
      setPublishing(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Create Video
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Import your MP4, generate details with AI, attach a custom thumbnail, and prepare for publishing.
          </p>
        </div>
        <Badge tone={activeProject?.status || 'Draft'}>
          {activeProject ? activeProject.status : 'New Project'}
        </Badge>
      </div>

      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {WORKFLOW_STEPS.map((step, index) => (
          <li
            key={step.id}
            className="flex items-start gap-3 rounded-xl border border-zinc-200 bg-white p-3.5"
          >
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-zinc-900 text-xs font-semibold text-white tabular-nums">
              {index + 1}
            </span>
            <div>
              <p className="text-sm font-medium text-zinc-900">{step.label}</p>
              <p className="mt-0.5 text-xs text-zinc-500">{step.description}</p>
            </div>
          </li>
        ))}
      </ol>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left Column: Video Import, Inspection, Script & Thumbnail Studio */}
        <div className="space-y-6 lg:col-span-5">
          <VideoImportWorkspace
            initialProject={activeProject}
            onProjectSaved={(saved) => {
              setActiveProject(saved);
              if (!confirmTitle) {
                setConfirmTitle(saved.metadata?.selected_title || saved.title || '');
              }
            }}
            onTitleChange={(nextTitle) => {
              if (!confirmTitle) setConfirmTitle(nextTitle);
            }}
          />

          <ThumbnailStudio
            project={activeProject}
            imageProviderConfigured={imageProviderConfigured}
            onProjectUpdated={(updated) => setActiveProject(updated)}
          />
        </div>

        {/* Right Column: AI Metadata Workspace & Publishing */}
        <div className="space-y-6 lg:col-span-7">
          <MetadataWorkspace
            project={activeProject}
            aiConfigured={aiConfigured}
            onProjectUpdated={(updated) => setActiveProject(updated)}
            onTitleSelected={(t) => setConfirmTitle(t)}
          />

          <Card>
            <CardHeader>
              <CardTitle>3. Publishing Options</CardTitle>
              <CardDescription>
                Privacy and scheduling are kept separate so nothing goes public by mistake
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-5">
              <div className="space-y-2">
                <p className="text-sm font-medium text-zinc-800">
                  Privacy (defaults to Private)
                </p>
                <div className="grid gap-2.5 sm:grid-cols-3">
                  {PRIVACY_OPTIONS.map((opt) => {
                    const selected = privacy === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        onClick={() => setPrivacy(opt.value)}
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

              <div className="space-y-3 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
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
                      className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${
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
                        setPrivacy('private');
                      }}
                      className={`rounded-md px-2.5 py-1 font-medium cursor-pointer ${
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
                  <div className="grid gap-3 pt-1 sm:grid-cols-3">
                    <Input
                      id="schedule-date"
                      type="date"
                      label="Date"
                      value={scheduleDate}
                      onChange={(e) => setScheduleDate(e.target.value)}
                    />
                    <Input
                      id="schedule-time"
                      type="time"
                      label="Time"
                      value={scheduleTime}
                      onChange={(e) => setScheduleTime(e.target.value)}
                    />
                    <Input
                      id="schedule-tz"
                      label="Timezone"
                      value={timezone}
                      onChange={(e) => setTimezone(e.target.value)}
                    />
                  </div>
                ) : (
                  <p className="text-xs text-zinc-500">
                    When you confirm publishing, the video uploads immediately with your chosen privacy setting.
                  </p>
                )}
              </div>

              {publishedJob ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-sky-900">
                  <span>
                    Publishing job started ({publishedJob.status}). Track transfer and processing progress cleanly.
                  </span>
                  <Link
                    href={`/publish?projectId=${activeProject?.id || ''}`}
                    className="inline-flex items-center gap-1 font-semibold underline"
                  >
                    Open Publishing Manager
                    <ExternalLink className="h-3 w-3" />
                  </Link>
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 pt-4">
                <div className="flex items-center gap-2 text-xs text-zinc-500">
                  <Lock className="h-3.5 w-3.5" />
                  <span>
                    {canPublish ? (
                      <>
                        Channel:{' '}
                        <strong className="font-medium text-zinc-800">
                          {youtubeStatus.channel.channelTitle}
                        </strong>
                      </>
                    ) : (
                      <>
                        Channel:{' '}
                        <Link
                          href="/integrations"
                          className="font-medium text-zinc-800 underline underline-offset-2"
                        >
                          {youtubeStatus?.connected
                            ? 'Approve publishing in Connections'
                            : 'Connect YouTube in Connections'}
                        </Link>
                      </>
                    )}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="secondary"
                    onClick={handleSaveDraft}
                    loading={savingDraft}
                    disabled={!activeProject?.id || publishing}
                  >
                    <Save className="h-4 w-4" />
                    <span>Save as Draft</span>
                  </Button>

                  <Button
                    onClick={() => setConfirmOpen(true)}
                    disabled={!activeProject?.video || !canPublish || publishing}
                  >
                    <UploadCloud className="h-4 w-4" />
                    <span>
                      {publishMode === 'schedule' ? 'Schedule' : 'Publish Now'}
                    </span>
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => !publishing && setConfirmOpen(false)}
        onConfirm={handleStartPublishing}
        title="Confirm Publishing Summary"
        description="Review these details before uploading begins."
        confirmLabel={publishMode === 'schedule' ? 'Start Scheduled Upload' : 'Confirm & Upload'}
      >
        <dl className="space-y-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3.5 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500">Title</dt>
            <dd className="truncate font-medium text-zinc-900">
              {confirmTitle || 'Untitled Video'}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500">Channel</dt>
            <dd className="font-medium text-zinc-900">
              {youtubeStatus?.channel?.channelTitle || 'Not connected'}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500">Privacy</dt>
            <dd className="font-medium capitalize text-zinc-900">
              {publishMode === 'schedule' ? 'Private (scheduled)' : privacy}
            </dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-zinc-500">Timing</dt>
            <dd className="font-medium text-zinc-900">
              {publishMode === 'schedule'
                ? `${scheduleDate || 'Date needed'} ${scheduleTime || ''} (${timezone})`
                : 'Immediate'}
            </dd>
          </div>
        </dl>
      </ConfirmDialog>
    </div>
  );
}
