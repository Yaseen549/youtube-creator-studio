'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  CheckCircle2,
  FileText,
  Film,
  FolderOpen,
  Info,
  RefreshCw,
  Save,
  Trash2,
  UploadCloud,
  Video,
} from 'lucide-react';
import { parseScriptFileContent } from '@/lib/validation/scriptRules';
import { validateVideoFileMeta } from '@/lib/validation/videoRules';
import {
  formatBitrate,
  formatDuration,
  formatFileSize,
  inspectVideoOnServer,
  probeVideoInBrowser,
  readAndValidateMp4Header,
  submitFormWithProgress,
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
import { ProgressBar } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';

export function VideoImportWorkspace({
  initialProject = null,
  onProjectSaved,
  onScriptChange,
  onTitleChange,
}) {
  const { notify } = useToast();
  const fileInputRef = useRef(null);
  const scriptInputRef = useRef(null);

  const [capabilities, setCapabilities] = useState({
    ffprobeAvailable: null,
    maxVideoSizeMb: 512,
  });

  const [projectId, setProjectId] = useState(initialProject?.id || null);
  const [projectTitle, setProjectTitle] = useState(initialProject?.title || '');
  const [scriptText, setScriptText] = useState(initialProject?.script_text || '');
  const [scriptSource, setScriptSource] = useState(initialProject?.script_source || 'none');
  const [scriptFilename, setScriptFilename] = useState(initialProject?.script_filename || null);
  const [userContext, setUserContext] = useState(initialProject?.user_context || '');

  const [selectedFile, setSelectedFile] = useState(null);
  const [dragActive, setDragActive] = useState(false);
  const [objectPreviewUrl, setObjectPreviewUrl] = useState(null);
  const [videoSpecs, setVideoSpecs] = useState(
    initialProject?.video
      ? {
          id: initialProject.video.id,
          originalFilename: initialProject.video.original_filename,
          mimeType: initialProject.video.mime_type,
          fileSizeBytes: initialProject.video.file_size_bytes,
          durationSeconds: initialProject.video.duration_seconds
            ? Number(initialProject.video.duration_seconds)
            : null,
          width: initialProject.video.width,
          height: initialProject.video.height,
          fps: initialProject.video.fps ? Number(initialProject.video.fps) : null,
          aspectRatio: initialProject.video.aspect_ratio,
          videoFormat: initialProject.video_format || 'shorts',
          videoCodec: initialProject.video.video_codec,
          audioCodec: initialProject.video.audio_codec,
          bitrateBps: initialProject.video.bitrate_bps,
          inspectionSource: initialProject.video.inspection_source || 'none',
          isValid: initialProject.video.is_valid,
          notes: [],
          ffprobeNotice:
            initialProject.video.inspection_source === 'ffprobe'
              ? null
              : 'Detailed codec and frame rate analysis was unavailable when this video was imported.',
        }
      : null
  );

  const [importStage, setImportStage] = useState('idle'); // idle | checking | inspecting | ready | error
  const [importProgress, setImportProgress] = useState(0);
  const [importError, setImportError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveProgress, setSaveProgress] = useState(0);
  const [saveError, setSaveError] = useState('');
  const [duplicateMatch, setDuplicateMatch] = useState(null);

  useEffect(() => {
    let active = true;
    fetch('/api/videos/inspect')
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (active && payload?.ok && payload.data) {
          setCapabilities(payload.data);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (objectPreviewUrl) {
        URL.revokeObjectURL(objectPreviewUrl);
      }
    };
  }, [objectPreviewUrl]);

  const activePreviewUrl =
    objectPreviewUrl ||
    (videoSpecs?.id ? `/api/videos/${videoSpecs.id}/stream` : null);

  async function processSelectedFile(file) {
    if (!file) return;

    setImportError('');
    setSaveError('');
    setImportStage('checking');
    setImportProgress(15);

    const basicCheck = validateVideoFileMeta({
      filename: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
      maxVideoSizeMb: capabilities.maxVideoSizeMb,
    });

    if (!basicCheck.valid) {
      setImportStage('error');
      setImportProgress(0);
      setImportError(basicCheck.errors[0]);
      return;
    }

    const headerResult = await readAndValidateMp4Header(file);
    if (!headerResult.check.valid) {
      setImportStage('error');
      setImportProgress(0);
      setImportError(headerResult.check.reason || 'Invalid MP4 file.');
      return;
    }

    if (objectPreviewUrl) {
      URL.revokeObjectURL(objectPreviewUrl);
    }
    const nextUrl = URL.createObjectURL(file);
    setObjectPreviewUrl(nextUrl);
    setSelectedFile(file);

    setImportProgress(35);
    const browserProbe = await probeVideoInBrowser(nextUrl);

    setImportStage('inspecting');
    setImportProgress(55);

    const formData = new FormData();
    const useFullProbe = Boolean(capabilities.ffprobeAvailable);
    if (useFullProbe) {
      formData.append('mode', 'full');
      formData.append('file', file);
    } else {
      formData.append('mode', 'header_only');
      formData.append('file', file.slice(0, 64), file.name);
    }
    formData.append('declaredSizeBytes', String(file.size));
    formData.append('declaredFilename', file.name);
    formData.append('declaredMimeType', file.type || 'video/mp4');
    if (browserProbe.width) formData.append('browserWidth', String(browserProbe.width));
    if (browserProbe.height) formData.append('browserHeight', String(browserProbe.height));
    if (browserProbe.durationSeconds) {
      formData.append('browserDuration', String(browserProbe.durationSeconds));
    }

    try {
      const { status, payload } = await inspectVideoOnServer(formData, (uploadPct) => {
        setImportProgress(Math.min(95, 55 + Math.round(uploadPct * 0.4)));
      });

      if (status >= 400 || !payload.ok) {
        setImportStage('error');
        setImportProgress(0);
        setImportError(payload?.error?.message || 'Could not inspect this video file.');
        return;
      }

      const data = payload.data;
      const meta = data.metadata || {};

      const merged = {
        id: null,
        originalFilename: file.name,
        mimeType: file.type || 'video/mp4',
        fileSizeBytes: file.size,
        durationSeconds: meta.durationSeconds ?? browserProbe.durationSeconds,
        width: meta.width ?? browserProbe.width,
        height: meta.height ?? browserProbe.height,
        fps: meta.fps ?? null,
        aspectRatio: meta.aspectRatio ?? browserProbe.aspectRatio,
        videoFormat: meta.videoFormat ?? browserProbe.videoFormat ?? 'shorts',
        videoCodec: meta.videoCodec ?? null,
        audioCodec: meta.audioCodec ?? null,
        bitrateBps: meta.bitrateBps ?? null,
        inspectionSource: data.inspectionSource || 'browser',
        isValid: Boolean(data.isValid),
        notes: meta.notes || browserProbe.notes || [],
        ffprobeNotice: data.ffprobeExtracted
          ? null
          : 'Detailed codec and frame rate analysis is unavailable here because the local video analyzer is not installed.',
      };

      setVideoSpecs(merged);
      if (!projectTitle.trim()) {
        const inferred = file.name.replace(/\.mp4$/i, '').replace(/[_-]+/g, ' ').trim();
        setProjectTitle(inferred || 'Untitled Video');
        onTitleChange?.(inferred || 'Untitled Video');
      }
      setImportStage('ready');
      setImportProgress(100);
    } catch (err) {
      setImportStage('error');
      setImportProgress(0);
      setImportError(err.message || 'Could not inspect this video.');
    }
  }

  function handleClearVideo() {
    if (objectPreviewUrl) URL.revokeObjectURL(objectPreviewUrl);
    setObjectPreviewUrl(null);
    setSelectedFile(null);
    setVideoSpecs(null);
    setImportStage('idle');
    setImportProgress(0);
    setImportError('');
    setSaveError('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function handleScriptFileSelected(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    const raw = await file.text();
    const parsed = parseScriptFileContent(file.name, raw);
    if (!parsed.valid) {
      notify({
        title: 'Script could not be imported',
        message: parsed.error,
        tone: 'error',
      });
      return;
    }
    setScriptText(parsed.text);
    setScriptSource('file');
    setScriptFilename(file.name);
    onScriptChange?.(parsed.text);
    notify({
      title: 'Script imported',
      message: `Loaded text from ${file.name}.`,
      tone: 'success',
    });
  }

  async function handleSaveToLibrary(allowDuplicate = false) {
    if (!videoSpecs) {
      setSaveError('Select and inspect an MP4 video before saving to your library.');
      return;
    }

    setSaving(true);
    setSaveProgress(0);
    setSaveError('');

    const resolvedTitle =
      projectTitle.trim() || videoSpecs.originalFilename.replace(/\.mp4$/i, '');

    try {
      let status;
      let result;

      if (!projectId || selectedFile) {
        if (!selectedFile) {
          setSaveError('Please select a video file to import.');
          return;
        }

        const formData = new FormData();
        formData.append('file', selectedFile);
        formData.append('title', resolvedTitle);
        formData.append('scriptText', scriptText.trim());
        formData.append('scriptSource', scriptText.trim() ? scriptSource : 'none');
        if (scriptFilename) formData.append('scriptFilename', scriptFilename);
        formData.append('userContext', userContext.trim());
        formData.append('allowDuplicate', String(Boolean(allowDuplicate)));
        if (videoSpecs.width) formData.append('browserWidth', String(videoSpecs.width));
        if (videoSpecs.height) formData.append('browserHeight', String(videoSpecs.height));
        if (videoSpecs.durationSeconds !== null && videoSpecs.durationSeconds !== undefined) {
          formData.append('browserDuration', String(videoSpecs.durationSeconds));
        }

        const url = projectId ? `/api/projects/${projectId}` : '/api/projects';
        const method = projectId ? 'PATCH' : 'POST';
        ({ status, payload: result } = await submitFormWithProgress(
          url,
          method,
          formData,
          (pct) => setSaveProgress(pct)
        ));
      } else {
        const response = await fetch(`/api/projects/${projectId}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: resolvedTitle,
            scriptText: scriptText.trim() || null,
            scriptSource: scriptText.trim() ? scriptSource : 'none',
            scriptFilename,
            userContext: userContext.trim() || null,
          }),
        });
        status = response.status;
        result = await response.json();
      }

      if (status === 409 && result?.error?.code === 'DUPLICATE_VIDEO') {
        setDuplicateMatch(result.data?.existingProject || null);
        return;
      }

      if (status >= 400 || !result.ok) {
        setSaveError(result?.error?.message || 'Could not save this video to your library.');
        return;
      }

      const saved = result.data.project;
      setProjectId(saved.id);
      setSelectedFile(null);
      if (saved.video) {
        setVideoSpecs((prev) => ({
          ...(prev || {}),
          id: saved.video.id,
          originalFilename: saved.video.original_filename,
          fileSizeBytes: saved.video.file_size_bytes,
          durationSeconds:
            saved.video.duration_seconds !== null
              ? Number(saved.video.duration_seconds)
              : null,
          width: saved.video.width,
          height: saved.video.height,
          fps: saved.video.fps !== null ? Number(saved.video.fps) : null,
          aspectRatio: saved.video.aspect_ratio,
          videoFormat: saved.video_format,
          videoCodec: saved.video.video_codec,
          audioCodec: saved.video.audio_codec,
          bitrateBps: saved.video.bitrate_bps,
          inspectionSource: saved.video.inspection_source,
          isValid: saved.video.is_valid,
        }));
      }
      setDuplicateMatch(null);
      onProjectSaved?.(saved);
      notify({
        title: projectId ? 'Project updated' : 'Saved to Video Library',
        message: 'Your video and project details are saved locally.',
        tone: 'success',
      });
    } catch (err) {
      setSaveError(err.message || 'Something went wrong while saving — please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-row items-start justify-between gap-4">
          <div>
            <CardTitle>1. Select &amp; Inspect Video</CardTitle>
            <CardDescription>
              MP4 files up to {capabilities.maxVideoSizeMb} MB • Stored locally in your studio library
            </CardDescription>
          </div>
          {videoSpecs ? (
            <Badge tone={videoSpecs.isValid ? 'Ready' : 'Failed'}>
              {videoSpecs.videoFormat === 'shorts'
                ? 'Shorts'
                : videoSpecs.videoFormat === 'square'
                  ? 'Square'
                  : 'Standard'}
            </Badge>
          ) : null}
        </CardHeader>
        <CardContent className="space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept=".mp4,video/mp4"
            className="hidden"
            onChange={(e) => processSelectedFile(e.target.files?.[0])}
          />

          {!videoSpecs ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                processSelectedFile(e.dataTransfer.files?.[0]);
              }}
              className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-10 text-center transition-colors ${
                dragActive
                  ? 'border-red-500 bg-red-50/40'
                  : 'border-zinc-300 bg-zinc-50'
              }`}
            >
              <div className="mb-3 flex h-11 w-11 items-center justify-center rounded-full border border-zinc-200 bg-white text-zinc-600">
                <Video className="h-5 w-5" />
              </div>
              <p className="text-sm font-medium text-zinc-900">
                Drag and drop your completed MP4 video here
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Supports vertical Shorts (1080 × 1920, 30 FPS) and standard videos
              </p>
              <Button
                variant="secondary"
                size="sm"
                className="mt-4"
                onClick={() => fileInputRef.current?.click()}
              >
                <UploadCloud className="h-4 w-4" />
                <span>Browse Video File</span>
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              {activePreviewUrl ? (
                <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-950">
                  <video
                    src={activePreviewUrl}
                    controls
                    playsInline
                    className={`mx-auto max-h-80 w-full object-contain ${
                      videoSpecs.videoFormat === 'shorts' ? 'max-w-[240px]' : ''
                    }`}
                  />
                </div>
              ) : null}

              <div className="grid grid-cols-2 gap-3 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 text-xs sm:grid-cols-3">
                <div>
                  <p className="text-zinc-500">Filename</p>
                  <p
                    className="mt-0.5 truncate font-medium text-zinc-900"
                    title={videoSpecs.originalFilename}
                  >
                    {videoSpecs.originalFilename}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">File Size</p>
                  <p className="mt-0.5 tabular-nums font-medium text-zinc-900">
                    {formatFileSize(videoSpecs.fileSizeBytes)}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Duration</p>
                  <p className="mt-0.5 tabular-nums font-medium text-zinc-900">
                    {formatDuration(videoSpecs.durationSeconds)}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Resolution</p>
                  <p className="mt-0.5 tabular-nums font-medium text-zinc-900">
                    {videoSpecs.width && videoSpecs.height
                      ? `${videoSpecs.width} × ${videoSpecs.height}`
                      : 'Unavailable'}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Aspect Ratio</p>
                  <p className="mt-0.5 tabular-nums font-medium text-zinc-900">
                    {videoSpecs.aspectRatio || 'Unavailable'}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Frame Rate</p>
                  <p className="mt-0.5 tabular-nums font-medium text-zinc-900">
                    {videoSpecs.fps ? `${videoSpecs.fps} FPS` : 'Not extracted'}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Video Codec</p>
                  <p className="mt-0.5 font-medium uppercase text-zinc-900">
                    {videoSpecs.videoCodec || 'Not extracted'}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Audio Codec</p>
                  <p className="mt-0.5 font-medium uppercase text-zinc-900">
                    {videoSpecs.audioCodec || 'Not extracted'}
                  </p>
                </div>
                <div>
                  <p className="text-zinc-500">Bitrate</p>
                  <p className="mt-0.5 tabular-nums font-medium text-zinc-900">
                    {formatBitrate(videoSpecs.bitrateBps) || 'Not extracted'}
                  </p>
                </div>
              </div>

              {videoSpecs.ffprobeNotice ? (
                <div className="flex items-start gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-xs text-zinc-600">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-zinc-500" />
                  <span>{videoSpecs.ffprobeNotice}</span>
                </div>
              ) : null}

              {videoSpecs.notes?.length > 0 ? (
                <ul className="space-y-1 text-xs text-zinc-600">
                  {videoSpecs.notes.map((note) => (
                    <li key={note} className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      <span>{note}</span>
                    </li>
                  ))}
                </ul>
              ) : null}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  <span>Replace Video</span>
                </Button>
                {!projectId ? (
                  <Button variant="ghost" size="sm" onClick={handleClearVideo}>
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Remove</span>
                  </Button>
                ) : null}
              </div>
            </div>
          )}

          {importStage === 'checking' || importStage === 'inspecting' ? (
            <ProgressBar
              value={importProgress}
              label={
                importStage === 'checking'
                  ? 'Checking video file...'
                  : 'Inspecting video properties...'
              }
            />
          ) : null}

          {saving && (selectedFile || !projectId) ? (
            <ProgressBar
              value={saveProgress}
              label="Importing video to your local library..."
            />
          ) : null}

          {importError ? (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{importError}</span>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Project Name &amp; Script Context</CardTitle>
          <CardDescription>
            Attach your narration script or notes before saving to the library
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <Input
            id="project-name"
            label="Project Name"
            value={projectTitle}
            onChange={(e) => {
              setProjectTitle(e.target.value);
              onTitleChange?.(e.target.value);
            }}
            placeholder="Working name for this video project"
          />

          <Textarea
            id="video-script"
            label="Video Script or Narration"
            rows={5}
            value={scriptText}
            onChange={(e) => {
              setScriptText(e.target.value);
              setScriptSource(e.target.value.trim() ? 'manual' : 'none');
              onScriptChange?.(e.target.value);
            }}
            placeholder="Paste your narration script or key talking points..."
          />

          <Textarea
            id="user-context"
            label="Topic Notes (Optional)"
            rows={2}
            value={userContext}
            onChange={(e) => setUserContext(e.target.value)}
            placeholder="Any extra context (e.g., whether this is a fan theory vs. established science)"
          />

          <input
            ref={scriptInputRef}
            type="file"
            accept=".txt,.md,.srt,.vtt,.json"
            className="hidden"
            onChange={handleScriptFileSelected}
          />

          {saveError ? (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{saveError}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => scriptInputRef.current?.click()}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>Import Script File</span>
            </Button>

            <div className="flex flex-wrap items-center gap-2">
              {projectId ? (
                <Link href={`/library/${projectId}`}>
                  <Button variant="secondary" size="sm">
                    <FolderOpen className="h-3.5 w-3.5" />
                    <span>Open Video</span>
                  </Button>
                </Link>
              ) : null}
              <Button
                size="sm"
                loading={saving}
                disabled={
                  !videoSpecs ||
                  importStage === 'checking' ||
                  importStage === 'inspecting'
                }
                onClick={() => handleSaveToLibrary(false)}
              >
                <Save className="h-3.5 w-3.5" />
                <span>{projectId ? 'Save Changes' : 'Save to Library'}</span>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={Boolean(duplicateMatch)}
        onClose={() => setDuplicateMatch(null)}
        onConfirm={() => {
          setDuplicateMatch(null);
          handleSaveToLibrary(true);
        }}
        title="This video is already in your library"
        description="You can open the existing video entry instead of creating a duplicate, or import a separate copy."
        confirmLabel="Import Separate Copy"
      >
        {duplicateMatch ? (
          <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-sm">
            <div>
              <p className="font-medium text-zinc-900">{duplicateMatch.title}</p>
              <p className="text-xs text-zinc-500">{duplicateMatch.filename}</p>
            </div>
            <Link href={`/library/${duplicateMatch.id}`}>
              <Button variant="secondary" size="sm">
                <Film className="h-3.5 w-3.5" />
                <span>Open Existing</span>
              </Button>
            </Link>
          </div>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}
