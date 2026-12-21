'use client';

import { useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  Image as ImageIcon,
  RefreshCw,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { formatFileSize, submitFormWithProgress } from '@/lib/video/clientProbe';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card';
import { ProgressBar } from '@/components/ui/States';
import { useToast } from '@/components/ui/Toast';

export function ThumbnailStudio({
  project,
  imageProviderConfigured = false,
  onProjectUpdated,
}) {
  const { notify } = useToast();
  const fileInputRef = useRef(null);

  const [dragActive, setDragActive] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');
  const [busyAssetId, setBusyAssetId] = useState('');

  const activeThumbnail = project?.active_thumbnail || null;
  const thumbnailAssets = (project?.assets || []).filter(
    (a) => a.asset_type === 'thumbnail'
  );
  const thumbnailConcept = project?.metadata?.thumbnail_concept || '';
  const thumbnailText = project?.metadata?.thumbnail_text || '';

  async function handleFileSelected(file) {
    if (!file) return;
    if (!project?.id) {
      setErrorMsg('Save your video project first before attaching a thumbnail.');
      return;
    }

    setErrorMsg('');
    setUploading(true);
    setUploadProgress(15);

    const formData = new FormData();
    formData.append('projectId', project.id);
    formData.append('file', file);

    try {
      const { status, payload } = await submitFormWithProgress(
        '/api/thumbnails',
        'POST',
        formData,
        (pct) => setUploadProgress(pct)
      );

      if (status >= 400 || !payload.ok) {
        setErrorMsg(payload?.error?.message || 'Could not upload thumbnail.');
        return;
      }

      onProjectUpdated?.(payload.data.project);
      notify({
        title: 'Thumbnail attached',
        message: 'Your custom thumbnail has been validated and saved.',
        tone: 'success',
      });
    } catch (err) {
      setErrorMsg(err.message || 'Could not upload thumbnail — please try again.');
    } finally {
      setUploading(false);
      setUploadProgress(0);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  }

  async function handleSelectExisting(assetId) {
    setBusyAssetId(assetId);
    setErrorMsg('');
    try {
      const response = await fetch(`/api/assets/${assetId}`, {
        method: 'PATCH',
      });
      const payload = await response.json();
      if (!response.ok || !payload.ok) {
        setErrorMsg(payload?.error?.message || 'Could not switch thumbnail.');
        return;
      }
      onProjectUpdated?.(payload.data.project);
      notify({
        title: 'Active thumbnail updated',
        message: 'Selected thumbnail is now active for this project.',
        tone: 'success',
      });
    } finally {
      setBusyAssetId('');
    }
  }

  async function handleDeleteAsset(assetId) {
    setBusyAssetId(assetId);
    setErrorMsg('');
    try {
      const response = await fetch(`/api/assets/${assetId}`, {
        method: 'DELETE',
      });
      const payload = await response.json();
      if (!response.ok || !payload.ok) {
        setErrorMsg(payload?.error?.message || 'Could not remove thumbnail.');
        return;
      }
      onProjectUpdated?.(payload.data.project);
      notify({
        title: 'Thumbnail removed',
        message: 'The image was removed from this project.',
        tone: 'info',
      });
    } finally {
      setBusyAssetId('');
    }
  }

  async function handleAiImageClick() {
    if (!project?.id) return;
    const response = await fetch('/api/thumbnails/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: project.id,
        prompt: thumbnailConcept || project.title,
      }),
    });
    const payload = await response.json();
    notify({
      title: 'AI image generation unavailable',
      message:
        payload?.error?.message ||
        'AI thumbnail image generation is not connected yet. Upload a custom JPG or PNG image.',
      tone: 'info',
    });
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle>Thumbnail</CardTitle>
          <CardDescription>
            JPG or PNG up to 50 MB • Kept separate from video details
          </CardDescription>
        </div>
        {activeThumbnail ? (
          <Badge tone={activeThumbnail.is_valid ? 'Ready' : 'Failed'}>
            {activeThumbnail.width && activeThumbnail.height
              ? `${activeThumbnail.width} × ${activeThumbnail.height}`
              : 'Attached'}
          </Badge>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-4">
        <input
          ref={fileInputRef}
          type="file"
          accept=".jpg,.jpeg,.png,image/jpeg,image/png"
          className="hidden"
          onChange={(e) => handleFileSelected(e.target.files?.[0])}
        />

        {!activeThumbnail ? (
          <div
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
            className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-4 py-8 text-center transition-colors ${
              dragActive
                ? 'border-red-500 bg-red-50/40'
                : 'border-zinc-300 bg-zinc-50'
            }`}
          >
            <div className="mb-2.5 flex h-10 w-10 items-center justify-center rounded-lg border border-zinc-200 bg-white text-zinc-500">
              <ImageIcon className="h-4 w-4" />
            </div>
            <p className="text-sm font-medium text-zinc-900">
              Drag and drop a custom thumbnail
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              {project?.video_format === 'shorts'
                ? 'Recommended: 9:16 vertical (1080 × 1920) JPG or PNG'
                : 'Recommended: 16:9 widescreen (1280 × 720) JPG or PNG'}
            </p>
            <Button
              variant="secondary"
              size="sm"
              className="mt-3.5"
              disabled={!project?.id || uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              <UploadCloud className="h-4 w-4" />
              <span>Upload Thumbnail</span>
            </Button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="overflow-hidden rounded-xl border border-zinc-200 bg-zinc-950 p-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={`/api/assets/${activeThumbnail.id}/file`}
                alt={activeThumbnail.original_filename || 'Custom video thumbnail'}
                className={`mx-auto max-h-72 rounded-lg object-contain ${
                  project?.video_format === 'shorts' ? 'max-w-[200px]' : 'w-full'
                }`}
              />
            </div>

            <div className="grid grid-cols-3 gap-2 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs">
              <div>
                <p className="text-zinc-500">Format</p>
                <p className="mt-0.5 font-medium uppercase text-zinc-900">
                  {activeThumbnail.mime_type === 'image/png' ? 'PNG' : 'JPG'}
                </p>
              </div>
              <div>
                <p className="text-zinc-500">Dimensions</p>
                <p className="mt-0.5 tabular-nums font-medium text-zinc-900">
                  {activeThumbnail.width && activeThumbnail.height
                    ? `${activeThumbnail.width} × ${activeThumbnail.height}`
                    : 'Unknown'}
                </p>
              </div>
              <div>
                <p className="text-zinc-500">Size</p>
                <p className="mt-0.5 tabular-nums font-medium text-zinc-900">
                  {formatFileSize(activeThumbnail.file_size_bytes)}
                </p>
              </div>
            </div>

            {activeThumbnail.validation_errors?.length > 0 ? (
              <div className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                {activeThumbnail.validation_errors.map((warn) => (
                  <p key={warn}>• {warn}</p>
                ))}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Replace</span>
              </Button>
              <a
                href={`/api/assets/${activeThumbnail.id}/file?download=1`}
                download
              >
                <Button variant="secondary" size="sm">
                  <Download className="h-3.5 w-3.5" />
                  <span>Download</span>
                </Button>
              </a>
              <Button
                variant="ghost"
                size="sm"
                loading={busyAssetId === activeThumbnail.id}
                onClick={() => handleDeleteAsset(activeThumbnail.id)}
              >
                <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                <span>Remove</span>
              </Button>
            </div>
          </div>
        )}

        {thumbnailAssets.length > 1 ? (
          <div className="space-y-2 border-t border-zinc-100 pt-3">
            <p className="text-xs font-medium text-zinc-700">
              Saved Thumbnails ({thumbnailAssets.length})
            </p>
            <div className="flex flex-wrap gap-2">
              {thumbnailAssets.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  disabled={busyAssetId === item.id}
                  onClick={() => handleSelectExisting(item.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-xs cursor-pointer ${
                    item.is_active
                      ? 'border-zinc-900 bg-zinc-900 text-white'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  {item.is_active ? <Check className="h-3 w-3" /> : null}
                  <span className="max-w-[140px] truncate">
                    {item.original_filename || 'Thumbnail'}
                  </span>
                </button>
              ))}
            </div>
          </div>
        ) : null}

        {uploading ? (
          <ProgressBar value={uploadProgress} label="Saving thumbnail..." />
        ) : null}

        {errorMsg ? (
          <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        {/* Honest AI Image Provider Status */}
        <div className="flex flex-col justify-between gap-2 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3 text-xs sm:flex-row sm:items-center">
          <div className="text-zinc-600">
            {imageProviderConfigured ? (
              <span>AI thumbnail generation is ready.</span>
            ) : (
              <span>
                AI thumbnail image generation is not connected yet.
                {thumbnailText ? ` Suggested text: "${thumbnailText}".` : ''}
              </span>
            )}
          </div>
          <Button
            variant="secondary"
            size="sm"
            disabled={!project?.id}
            onClick={handleAiImageClick}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>Generate Image</span>
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
