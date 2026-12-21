import { getDatabase } from '@/lib/db/database';
import { getServerEnv } from '@/lib/env';
import { classifyVideoFormat } from '@/lib/validation/videoRules';
import {
  deleteStoredFile,
  resolveSafeStoragePath,
} from '@/services/storage/storageService';
import { storeUploadedVideo } from '@/services/storage/videoStorage';
import {
  checkFfprobeAvailability,
  inspectFilePathWithFfprobe,
} from '@/services/video/ffprobeService';

/**
 * Imports a video into local STORAGE_PATH and runs optional FFprobe inspection directly on
 * the stored file path without duplicating temp files or fabricating missing fields.
 */
export async function importAndInspectVideo({
  file,
  buffer,
  originalFilename,
  mimeType = 'video/mp4',
  declaredSizeBytes,
  browserSpecs = {},
  storageRoot,
}) {
  const env = getServerEnv();
  const stored = await storeUploadedVideo({
    file,
    buffer,
    originalFilename,
    mimeType,
    declaredSizeBytes,
    maxVideoSizeMb: env.MAX_VIDEO_SIZE_MB,
    storageRoot,
  });

  const ffprobeResult = await inspectFilePathWithFfprobe(stored.absolutePath);
  const browserWidth = browserSpecs.width || null;
  const browserHeight = browserSpecs.height || null;
  const browserDuration = browserSpecs.durationSeconds ?? null;

  if (ffprobeResult.available && ffprobeResult.extracted && ffprobeResult.metadata) {
    const meta = ffprobeResult.metadata;
    return {
      stored,
      metadata: {
        durationSeconds: meta.durationSeconds ?? browserDuration,
        width: meta.width ?? browserWidth,
        height: meta.height ?? browserHeight,
        fps: meta.fps,
        aspectRatio: meta.aspectRatio,
        videoFormat: meta.videoFormat,
        videoCodec: meta.videoCodec,
        audioCodec: meta.audioCodec,
        bitrateBps: meta.bitrateBps,
        inspectionSource: 'ffprobe',
        inspectionDetails: {
          containerBrand: stored.containerBrand || null,
          ffprobeAvailable: true,
          ffprobeExtracted: true,
          pixelFormat: meta.pixelFormat || null,
          hasAudio: meta.hasAudio ?? null,
        },
        isValid: true,
        validationErrors: [],
      },
    };
  }

  if (ffprobeResult.available && !ffprobeResult.extracted) {
    await deleteStoredFile(stored.storagePath, storageRoot).catch(() => {});
    throw new Error(
      ffprobeResult.error || 'Could not verify video streams inside this MP4 file.'
    );
  }

  const classification = classifyVideoFormat({
    width: browserWidth,
    height: browserHeight,
    durationSeconds: browserDuration,
  });

  return {
    stored,
    metadata: {
      durationSeconds: browserDuration,
      width: browserWidth,
      height: browserHeight,
      fps: null,
      aspectRatio: classification.aspectRatio,
      videoFormat: classification.videoFormat,
      videoCodec: null,
      audioCodec: null,
      bitrateBps: null,
      inspectionSource: 'browser',
      inspectionDetails: {
        containerBrand: stored.containerBrand || null,
        ffprobeAvailable: false,
        ffprobeExtracted: false,
      },
      isValid: true,
      validationErrors: [],
    },
  };
}

export async function getVideoRecordById(videoId, dbPath) {
  const db = getDatabase(dbPath);
  return (
    db.prepare('SELECT * FROM videos WHERE id = ?').get(videoId) || null
  );
}

export async function getVideoRecordByProjectId(projectId, dbPath) {
  const db = getDatabase(dbPath);
  return (
    db.prepare('SELECT * FROM videos WHERE project_id = ?').get(projectId) || null
  );
}

export function resolveVideoDiskPath(videoRecord, storageRoot) {
  if (!videoRecord?.storage_path) return null;
  return resolveSafeStoragePath(videoRecord.storage_path, storageRoot);
}

export async function getVideoCapabilities() {
  const env = getServerEnv();
  const ffprobe = await checkFfprobeAvailability();
  return {
    ffprobeAvailable: ffprobe.available,
    maxVideoSizeMb: env.MAX_VIDEO_SIZE_MB,
  };
}
