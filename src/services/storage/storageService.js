import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { getServerEnv } from '@/lib/env';

const SUBDIRS = ['videos', 'assets', 'temp'];

export function resolveStorageRoot(rootOverride) {
  const configured = (rootOverride ?? getServerEnv().STORAGE_PATH).trim();
  if (!configured) {
    throw new Error('STORAGE_PATH is not configured.');
  }
  return path.isAbsolute(configured)
    ? configured
    : path.resolve(process.cwd(), configured);
}

export async function ensureStorageDirectories(rootOverride) {
  const root = resolveStorageRoot(rootOverride);
  await fsp.mkdir(root, { recursive: true });
  await Promise.all(
    SUBDIRS.map((dir) => fsp.mkdir(path.join(root, dir), { recursive: true }))
  );
  return root;
}

/**
 * Resolves a relative storage path safely inside STORAGE_PATH.
 * Prevents path traversal (`..`), null bytes, and absolute-path escapes.
 * @param {string} relativePath
 * @param {string} [rootOverride]
 */
export function resolveSafeStoragePath(relativePath, rootOverride) {
  if (typeof relativePath !== 'string' || !relativePath.trim()) {
    throw new Error('Invalid storage path.');
  }
  if (relativePath.includes('\0') || path.isAbsolute(relativePath)) {
    throw new Error('Unsafe storage path rejected.');
  }

  const root = resolveStorageRoot(rootOverride);
  const resolved = path.resolve(root, relativePath);
  const rootWithSep = root.endsWith(path.sep) ? root : `${root}${path.sep}`;

  if (!resolved.startsWith(rootWithSep)) {
    throw new Error('Path traversal attempt rejected.');
  }

  return resolved;
}

export async function deleteStoredFile(relativePath, rootOverride) {
  if (!relativePath) return false;
  const fullPath = resolveSafeStoragePath(relativePath, rootOverride);
  try {
    await fsp.unlink(fullPath);
    return true;
  } catch (error) {
    if (error?.code === 'ENOENT') return false;
    throw error;
  }
}

export async function statStoredFile(relativePath, rootOverride) {
  const fullPath = resolveSafeStoragePath(relativePath, rootOverride);
  return fsp.stat(fullPath);
}

export function createStoredFileStream(relativePath, options, rootOverride) {
  const fullPath = resolveSafeStoragePath(relativePath, rootOverride);
  return fs.createReadStream(fullPath, options);
}
