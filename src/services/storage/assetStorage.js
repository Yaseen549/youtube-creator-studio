import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  deleteStoredFile,
  ensureStorageDirectories,
  resolveSafeStoragePath,
} from '@/services/storage/storageService';

const MIME_TO_EXT = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
};

/**
 * Stores a validated thumbnail or generated asset under `STORAGE_PATH/assets/<uuid>.<ext>`.
 * @param {{ buffer: Buffer, mimeType: string, storageRoot?: string }} input
 */
export async function storeAssetBuffer({ buffer, mimeType, storageRoot }) {
  const ext = MIME_TO_EXT[mimeType];
  if (!ext) {
    throw new Error('Unsupported asset image format.');
  }
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new Error('Asset file is empty.');
  }

  await ensureStorageDirectories(storageRoot);

  const uuid = crypto.randomUUID();
  const tempRelative = path.join('temp', `${uuid}.${ext}.part`);
  const finalRelative = path.join('assets', `${uuid}.${ext}`);
  const tempFullPath = resolveSafeStoragePath(tempRelative, storageRoot);
  const finalFullPath = resolveSafeStoragePath(finalRelative, storageRoot);

  try {
    await fsp.writeFile(tempFullPath, buffer, { flag: 'wx' });
    await fsp.rename(tempFullPath, finalFullPath);

    return {
      storedFilename: `${uuid}.${ext}`,
      storagePath: finalRelative.replace(/\\/g, '/'),
      fileSizeBytes: buffer.length,
    };
  } catch (error) {
    await deleteStoredFile(tempRelative, storageRoot).catch(() => {});
    throw error;
  }
}
