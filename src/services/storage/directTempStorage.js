import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import {
  MAX_THUMBNAIL_BYTES,
  MIN_THUMBNAIL_BYTES,
  validateImageMagicBytes,
} from '@/lib/validation/thumbnailRules';
import { validateMp4HeaderBytes } from '@/lib/validation/videoRules';
import {
  deleteStoredFile,
  ensureStorageDirectories,
  resolveSafeStoragePath,
} from '@/services/storage/storageService';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DIRECT_VIDEO_TYPES = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
};

const MIME_TO_VIDEO_EXT = {
  'video/mp4': '.mp4',
  'application/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
};

const THUMB_MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
};

const DEFAULT_STALE_MS = 2 * 60 * 60 * 1000; // 2 hours

export class DirectTempStorageError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'DirectTempStorageError';
    this.code = code;
    this.status = status;
  }
}

export function isValidSessionId(sessionId) {
  return typeof sessionId === 'string' && UUID_PATTERN.test(sessionId.trim());
}

export function validateDirectVideoMeta({
  filename,
  mimeType = '',
  sizeBytes,
  allowUnknownSize = false,
  maxVideoSizeMb = 512,
}) {
  const errors = [];
  const rawName = String(filename || '').trim();
  const ext = path.extname(rawName).toLowerCase();
  const normalizedMime = String(mimeType || '').trim().toLowerCase();

  let resolvedExt = ext;
  if (!DIRECT_VIDEO_TYPES[resolvedExt]) {
    if (MIME_TO_VIDEO_EXT[normalizedMime]) {
      resolvedExt = MIME_TO_VIDEO_EXT[normalizedMime];
    } else {
      errors.push('Unsupported video format. Please choose an MP4, MOV, or WebM video.');
    }
  }

  if (
    normalizedMime &&
    !MIME_TO_VIDEO_EXT[normalizedMime] &&
    normalizedMime !== 'application/octet-stream'
  ) {
    errors.push('Unsupported video format. Choose an MP4, MOV, or WebM file.');
  }

  if (!(allowUnknownSize && (sizeBytes === undefined || sizeBytes === null))) {
    if (
      typeof sizeBytes !== 'number' ||
      !Number.isFinite(sizeBytes) ||
      sizeBytes <= 0
    ) {
      errors.push('The selected video file is empty or unreadable.');
    } else if (sizeBytes > maxVideoSizeMb * 1024 * 1024) {
      errors.push(`Video exceeds the allowed ${maxVideoSizeMb} MB size limit.`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    ext: DIRECT_VIDEO_TYPES[resolvedExt] ? resolvedExt : '.mp4',
    mimeType:
      DIRECT_VIDEO_TYPES[resolvedExt] ||
      (normalizedMime && MIME_TO_VIDEO_EXT[normalizedMime]
        ? normalizedMime
        : 'video/mp4'),
  };
}

export function validateDirectVideoMagicBytes(bytes, ext = '.mp4') {
  if (!bytes || bytes.length < 12) {
    return {
      valid: false,
      reason: 'The file is too small or incomplete to be a valid video.',
    };
  }

  if (ext === '.webm') {
    const isEbml =
      bytes[0] === 0x1a &&
      bytes[1] === 0x45 &&
      bytes[2] === 0xdf &&
      bytes[3] === 0xa3;
    return isEbml
      ? { valid: true }
      : { valid: false, reason: 'This file does not appear to be a valid WebM video.' };
  }

  if (ext === '.mov') {
    const boxType = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
    if (
      boxType === 'ftyp' ||
      boxType === 'moov' ||
      boxType === 'wide' ||
      boxType === 'mdat' ||
      boxType === 'free'
    ) {
      return { valid: true };
    }
    return {
      valid: false,
      reason: 'This file does not appear to be a valid MOV video.',
    };
  }

  const mp4Check = validateMp4HeaderBytes(bytes);
  return mp4Check.valid
    ? { valid: true }
    : { valid: false, reason: mp4Check.reason };
}

function manifestRelPath(sessionId) {
  return path.join('temp', `direct-${sessionId}.json`);
}

async function writeManifest(manifest, storageRoot) {
  const fullPath = resolveSafeStoragePath(manifestRelPath(manifest.sessionId), storageRoot);
  await fsp.writeFile(fullPath, JSON.stringify(manifest), 'utf8');
}

/**
 * Best-effort cleanup of abandoned temporary direct-publish files older than `maxAgeMs`.
 */
export async function cleanupStaleDirectTempFiles({
  storageRoot,
  maxAgeMs = DEFAULT_STALE_MS,
} = {}) {
  try {
    const tempDir = resolveSafeStoragePath('temp', storageRoot);
    const entries = await fsp.readdir(tempDir);
    const cutoff = Date.now() - maxAgeMs;

    await Promise.all(
      entries
        .filter((name) => name.startsWith('direct-'))
        .map(async (name) => {
          try {
            const fullPath = path.join(tempDir, name);
            const stat = await fsp.stat(fullPath);
            if (stat.mtimeMs < cutoff) {
              await fsp.unlink(fullPath);
            }
          } catch {
            // Ignore race conditions on cleanup
          }
        })
    );
  } catch {
    // Non-fatal if temp directory doesn't exist yet
  }
}

/**
 * Streams a video file to `STORAGE_PATH/temp/direct-<sessionId><ext>` for ephemeral AI analysis
 * and YouTube publishing without storing it in the permanent Creator Studio Video Library.
 */
export async function storeDirectTempVideo({
  file,
  buffer,
  stream,
  originalFilename,
  mimeType = '',
  declaredSizeBytes,
  maxVideoSizeMb = 512,
  storageRoot,
}) {
  const sizeHint = declaredSizeBytes ?? file?.size ?? buffer?.length ?? null;
  const metaCheck = validateDirectVideoMeta({
    filename: originalFilename,
    mimeType,
    sizeBytes: sizeHint,
    allowUnknownSize: Boolean(stream),
    maxVideoSizeMb,
  });

  if (!metaCheck.valid) {
    if (stream && typeof stream.resume === 'function') {
      stream.resume();
    }
    throw new DirectTempStorageError('INVALID_VIDEO_FILE', metaCheck.errors[0], 400);
  }

  await ensureStorageDirectories(storageRoot);
  void cleanupStaleDirectTempFiles({ storageRoot });

  const sessionId = crypto.randomUUID();
  const safeExt = metaCheck.ext;
  const relativePath = path.join('temp', `direct-${sessionId}${safeExt}`);
  const fullPath = resolveSafeStoragePath(relativePath, storageRoot);
  const maxBytes = maxVideoSizeMb * 1024 * 1024;

  let totalBytes = 0;
  let headerBytes = Buffer.alloc(0);

  try {
    const sourceStream = stream
      ? stream
      : buffer
        ? Readable.from(buffer)
        : Readable.fromWeb(file.stream());

    await new Promise((resolve, reject) => {
      const writeStream = fs.createWriteStream(fullPath, { flags: 'wx' });

      sourceStream.on('data', (chunk) => {
        const bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += bufChunk.length;
        if (totalBytes > maxBytes) {
          sourceStream.destroy(
            new DirectTempStorageError(
              'FILE_TOO_LARGE',
              `Video exceeds the configured ${maxVideoSizeMb} MB limit.`,
              413
            )
          );
          return;
        }
        if (headerBytes.length < 32) {
          headerBytes = Buffer.concat([
            headerBytes,
            bufChunk.subarray(0, 32 - headerBytes.length),
          ]);
        }
      });

      sourceStream.on('error', (err) => {
        writeStream.destroy();
        reject(err);
      });
      writeStream.on('error', reject);
      writeStream.on('finish', resolve);

      sourceStream.pipe(writeStream);
    });

    if (totalBytes === 0) {
      throw new DirectTempStorageError(
        'EMPTY_VIDEO',
        'The selected video file is empty or unreadable.',
        400
      );
    }

    const headerCheck = validateDirectVideoMagicBytes(headerBytes, safeExt);
    if (!headerCheck.valid) {
      throw new DirectTempStorageError(
        'CORRUPT_OR_UNSUPPORTED_VIDEO',
        headerCheck.reason,
        400
      );
    }

    const normalizedRel = relativePath.replace(/\\/g, '/');
    const safeFilename = path.basename(String(originalFilename || `video${safeExt}`));

    const manifest = {
      sessionId,
      originalFilename: safeFilename,
      mimeType: metaCheck.mimeType,
      storagePath: normalizedRel,
      fileSizeBytes: totalBytes,
      thumbnailPath: null,
      thumbnailMimeType: null,
      createdAt: new Date().toISOString(),
    };

    await writeManifest(manifest, storageRoot);
    return { ...manifest, fullPath };
  } catch (error) {
    await deleteStoredFile(relativePath, storageRoot).catch(() => {});
    await deleteStoredFile(manifestRelPath(sessionId), storageRoot).catch(() => {});
    throw error;
  }
}

/**
 * Attaches an optional temporary thumbnail image (JPG or PNG) to an active direct-publish session.
 */
export async function storeDirectTempThumbnail({
  sessionId,
  file,
  buffer,
  storageRoot,
}) {
  if (!isValidSessionId(sessionId)) {
    throw new DirectTempStorageError('INVALID_SESSION_ID', 'Invalid temporary video session.', 400);
  }

  const manifest = await getDirectTempSession(sessionId, storageRoot);
  if (!manifest) {
    throw new DirectTempStorageError(
      'TEMP_SESSION_NOT_FOUND',
      'Temporary video expired. Please select your video again.',
      404
    );
  }

  const imageBytes = buffer
    ? Buffer.isBuffer(buffer)
      ? buffer
      : Buffer.from(buffer)
    : Buffer.from(await file.arrayBuffer());

  if (imageBytes.length < MIN_THUMBNAIL_BYTES || imageBytes.length > MAX_THUMBNAIL_BYTES) {
    throw new DirectTempStorageError(
      'INVALID_THUMBNAIL_SIZE',
      'Thumbnail image must be a valid JPG or PNG file under 50 MB.',
      400
    );
  }

  const magicCheck = validateImageMagicBytes(imageBytes);
  if (!magicCheck.valid) {
    throw new DirectTempStorageError('INVALID_THUMBNAIL_FORMAT', magicCheck.error, 400);
  }

  const ext = THUMB_MIME_TO_EXT[magicCheck.mimeType];
  if (manifest.thumbnailPath) {
    await deleteStoredFile(manifest.thumbnailPath, storageRoot).catch(() => {});
  }

  const relativePath = path.join('temp', `direct-${sessionId}-thumb.${ext}`);
  const fullPath = resolveSafeStoragePath(relativePath, storageRoot);
  await fsp.writeFile(fullPath, imageBytes);

  const updated = {
    ...manifest,
    thumbnailPath: relativePath.replace(/\\/g, '/'),
    thumbnailMimeType: magicCheck.mimeType,
  };
  await writeManifest(updated, storageRoot);
  return updated;
}

export async function getDirectTempSession(sessionId, storageRoot) {
  if (!isValidSessionId(sessionId)) return null;
  try {
    const manifestFull = resolveSafeStoragePath(manifestRelPath(sessionId), storageRoot);
    const raw = await fsp.readFile(manifestFull, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed?.storagePath) return null;

    // Verify referenced paths cannot escape STORAGE_PATH/temp
    const videoFullPath = resolveSafeStoragePath(parsed.storagePath, storageRoot);
    await fsp.stat(videoFullPath);

    return {
      ...parsed,
      fullPath: videoFullPath,
    };
  } catch {
    return null;
  }
}

/**
 * Deletes the temporary video, optional thumbnail, and sidecar manifest for a direct-publish session.
 */
export async function cleanupDirectTempSession(sessionId, storageRoot) {
  if (!isValidSessionId(sessionId)) return false;

  let removedAny = false;
  try {
    const manifestFull = resolveSafeStoragePath(manifestRelPath(sessionId), storageRoot);
    const raw = await fsp.readFile(manifestFull, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed?.storagePath) {
      removedAny = (await deleteStoredFile(parsed.storagePath, storageRoot).catch(() => false)) || removedAny;
    }
    if (parsed?.thumbnailPath) {
      removedAny = (await deleteStoredFile(parsed.thumbnailPath, storageRoot).catch(() => false)) || removedAny;
    }
  } catch {
    // Manifest missing or unreadable; still sweep standard extensions below
  }

  for (const ext of ['.mp4', '.mov', '.webm']) {
    removedAny =
      (await deleteStoredFile(path.join('temp', `direct-${sessionId}${ext}`), storageRoot).catch(() => false)) ||
      removedAny;
  }
  for (const ext of ['jpg', 'png']) {
    removedAny =
      (await deleteStoredFile(path.join('temp', `direct-${sessionId}-thumb.${ext}`), storageRoot).catch(() => false)) ||
      removedAny;
  }
  removedAny =
    (await deleteStoredFile(manifestRelPath(sessionId), storageRoot).catch(() => false)) ||
    removedAny;

  return removedAny;
}
