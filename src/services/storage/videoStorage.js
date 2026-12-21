import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import {
  validateMp4HeaderBytes,
  validateVideoFileMeta,
} from '@/lib/validation/videoRules';
import {
  deleteStoredFile,
  ensureStorageDirectories,
  resolveSafeStoragePath,
} from '@/services/storage/storageService';

export class VideoStorageValidationError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'VideoStorageValidationError';
    this.code = code;
  }
}

/**
 * Streams an uploaded Web `File` (or Node Buffer) safely to a temporary file inside
 * `STORAGE_PATH/temp`, enforces `maxVideoSizeMb`, validates the MP4 `ftyp` header,
 * computes its SHA-256 checksum, and atomically moves it to `STORAGE_PATH/videos/<uuid>.mp4`.
 */
export async function storeUploadedVideo({
  file,
  buffer,
  originalFilename,
  mimeType = 'video/mp4',
  declaredSizeBytes,
  maxVideoSizeMb = 512,
  storageRoot,
}) {
  const sizeHint = declaredSizeBytes ?? file?.size ?? buffer?.length ?? 0;
  const metaCheck = validateVideoFileMeta({
    filename: originalFilename,
    mimeType,
    sizeBytes: sizeHint,
    maxVideoSizeMb,
  });

  if (!metaCheck.valid) {
    throw new VideoStorageValidationError('INVALID_VIDEO_FILE', metaCheck.errors[0]);
  }

  await ensureStorageDirectories(storageRoot);

  const uuid = crypto.randomUUID();
  const tempRelative = path.join('temp', `${uuid}.part`);
  const finalRelative = path.join('videos', `${uuid}.mp4`);
  const tempFullPath = resolveSafeStoragePath(tempRelative, storageRoot);
  const finalFullPath = resolveSafeStoragePath(finalRelative, storageRoot);
  const maxBytes = maxVideoSizeMb * 1024 * 1024;

  const hash = crypto.createHash('sha256');
  let totalBytes = 0;
  let headerBytes = Buffer.alloc(0);

  try {
    const sourceStream = buffer
      ? Readable.from(buffer)
      : Readable.fromWeb(file.stream());

    await new Promise((resolve, reject) => {
      const writeStream = fs.createWriteStream(tempFullPath, { flags: 'wx' });

      sourceStream.on('data', (chunk) => {
        const bufChunk = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        totalBytes += bufChunk.length;
        if (totalBytes > maxBytes) {
          sourceStream.destroy(
            new VideoStorageValidationError(
              'FILE_TOO_LARGE',
              `Video exceeds the configured ${maxVideoSizeMb} MB limit.`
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
        hash.update(bufChunk);
      });

      sourceStream.on('error', (err) => {
        writeStream.destroy();
        reject(err);
      });

      writeStream.on('error', reject);
      writeStream.on('finish', resolve);

      sourceStream.pipe(writeStream);
    });

    if (totalBytes <= 0) {
      throw new VideoStorageValidationError(
        'EMPTY_FILE',
        'The selected video file is empty or unreadable.'
      );
    }

    const headerCheck = validateMp4HeaderBytes(headerBytes);
    if (!headerCheck.valid) {
      throw new VideoStorageValidationError(
        'INVALID_MP4_CONTAINER',
        headerCheck.reason || 'This file does not appear to be a valid MP4 video.'
      );
    }

    await fsp.rename(tempFullPath, finalFullPath);

    return {
      storedFilename: `${uuid}.mp4`,
      storagePath: finalRelative.replace(/\\/g, '/'),
      absolutePath: finalFullPath,
      fileSizeBytes: totalBytes,
      sha256Checksum: hash.digest('hex'),
      containerBrand: headerCheck.brand,
    };
  } catch (error) {
    await deleteStoredFile(tempRelative, storageRoot).catch(() => {});
    throw error;
  }
}
