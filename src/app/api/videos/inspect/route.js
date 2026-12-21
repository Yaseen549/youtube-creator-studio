import { NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/env';
import {
  classifyVideoFormat,
  validateMp4HeaderBytes,
  validateVideoFileMeta,
} from '@/lib/validation/videoRules';
import { requireOwnerSession } from '@/services/security/session';
import {
  checkFfprobeAvailability,
  inspectBufferWithFfprobe,
} from '@/services/video/ffprobeService';

export async function GET(request) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) {
    return auth.response;
  }

  const env = getServerEnv();
  const ffprobe = await checkFfprobeAvailability();

  return NextResponse.json(
    {
      ok: true,
      data: {
        ffprobeAvailable: ffprobe.available,
        maxVideoSizeMb: env.MAX_VIDEO_SIZE_MB,
      },
      error: null,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function POST(request) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) {
    return auth.response;
  }

  const env = getServerEnv();

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: { code: 'INVALID_FORM', message: 'Could not read uploaded video data.' },
      },
      { status: 400 }
    );
  }

  const file = formData.get('file');
  const mode = String(formData.get('mode') || 'full');
  const declaredSize = Number(formData.get('declaredSizeBytes') || (file?.size ?? 0));
  const declaredName = String(formData.get('declaredFilename') || file?.name || '');
  const declaredMime = String(formData.get('declaredMimeType') || file?.type || '');
  const browserWidth = Number(formData.get('browserWidth') || 0) || null;
  const browserHeight = Number(formData.get('browserHeight') || 0) || null;
  const browserDuration = Number(formData.get('browserDuration') || 0) || null;

  if (!file || typeof file.arrayBuffer !== 'function') {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: { code: 'MISSING_FILE', message: 'Please select a video file to inspect.' },
      },
      { status: 400 }
    );
  }

  const metaCheck = validateVideoFileMeta({
    filename: declaredName,
    mimeType: declaredMime,
    sizeBytes: declaredSize,
    maxVideoSizeMb: env.MAX_VIDEO_SIZE_MB,
  });

  if (!metaCheck.valid) {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: { code: 'INVALID_VIDEO_FILE', message: metaCheck.errors[0] },
      },
      { status: 400 }
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const headerCheck = validateMp4HeaderBytes(buffer);
  if (!headerCheck.valid) {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'INVALID_MP4_CONTAINER',
          message: headerCheck.reason || 'This file does not appear to be a valid MP4 video.',
        },
      },
      { status: 400 }
    );
  }

  const browserClassification = classifyVideoFormat({
    width: browserWidth,
    height: browserHeight,
    durationSeconds: browserDuration,
  });

  // If only the MP4 header was uploaded (when FFprobe is unavailable or file is large),
  // never pretend FFprobe extracted codec/FPS.
  if (mode === 'header_only') {
    const ffprobe = await checkFfprobeAvailability();
    return NextResponse.json(
      {
        ok: true,
        data: {
          isValid: true,
          containerBrand: headerCheck.brand,
          ffprobeAvailable: ffprobe.available,
          ffprobeExtracted: false,
          inspectionSource: 'browser',
          metadata: {
            durationSeconds: browserDuration,
            width: browserWidth,
            height: browserHeight,
            fps: null,
            aspectRatio: browserClassification.aspectRatio,
            videoFormat: browserClassification.videoFormat,
            shortsEligible: browserClassification.shortsEligible,
            notes: browserClassification.notes,
            videoCodec: null,
            audioCodec: null,
            bitrateBps: null,
          },
        },
        error: null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const probe = await inspectBufferWithFfprobe(buffer);
  if (!probe.available) {
    return NextResponse.json(
      {
        ok: true,
        data: {
          isValid: true,
          containerBrand: headerCheck.brand,
          ffprobeAvailable: false,
          ffprobeExtracted: false,
          inspectionSource: 'browser',
          notice: probe.error,
          metadata: {
            durationSeconds: browserDuration,
            width: browserWidth,
            height: browserHeight,
            fps: null,
            aspectRatio: browserClassification.aspectRatio,
            videoFormat: browserClassification.videoFormat,
            shortsEligible: browserClassification.shortsEligible,
            notes: browserClassification.notes,
            videoCodec: null,
            audioCodec: null,
            bitrateBps: null,
          },
        },
        error: null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (!probe.extracted) {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'VIDEO_INSPECTION_FAILED',
          message: probe.error || 'Could not verify video streams inside this MP4 file.',
        },
      },
      { status: 422 }
    );
  }

  return NextResponse.json(
    {
      ok: true,
      data: {
        isValid: true,
        containerBrand: headerCheck.brand,
        ffprobeAvailable: true,
        ffprobeExtracted: true,
        inspectionSource: 'ffprobe',
        metadata: probe.metadata,
      },
      error: null,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
