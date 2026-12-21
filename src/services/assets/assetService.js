import crypto from 'node:crypto';
import { getDatabase, withTransaction } from '@/lib/db/database';
import {
  extractImageDimensions,
  MAX_THUMBNAIL_BYTES,
  validateImageMagicBytes,
  validateThumbnailSpec,
} from '@/lib/validation/thumbnailRules';
import { storeAssetBuffer } from '@/services/storage/assetStorage';
import { deleteStoredFile } from '@/services/storage/storageService';

export class ThumbnailValidationError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'ThumbnailValidationError';
    this.code = code;
  }
}

export class AssetNotFoundError extends Error {
  constructor() {
    super('Thumbnail not found.');
    this.name = 'AssetNotFoundError';
    this.code = 'NOT_FOUND';
  }
}

function formatAssetRow(row) {
  if (!row) return null;
  let validationErrors = [];
  try {
    validationErrors = JSON.parse(row.validation_errors || '[]');
  } catch {
    validationErrors = [];
  }
  return {
    ...row,
    is_valid: Boolean(row.is_valid),
    is_active: Boolean(row.is_active),
    validation_errors: validationErrors,
  };
}

/**
 * Validates and saves a custom thumbnail image to STORAGE_PATH/assets/ and SQLite `assets`.
 */
export async function uploadProjectThumbnail({
  projectId,
  buffer,
  originalFilename = 'thumbnail.png',
  storageRoot,
  dbPath,
}) {
  const db = getDatabase(dbPath);
  const project = db
    .prepare('SELECT id, video_format FROM projects WHERE id = ?')
    .get(projectId);

  if (!project) {
    throw new AssetNotFoundError();
  }

  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new ThumbnailValidationError('EMPTY_FILE', 'Please select a JPG or PNG image.');
  }
  if (buffer.length > MAX_THUMBNAIL_BYTES) {
    throw new ThumbnailValidationError(
      'FILE_TOO_LARGE',
      'Thumbnail exceeds the 50 MB YouTube limit.'
    );
  }

  const magic = validateImageMagicBytes(buffer);
  if (!magic.valid || !magic.mimeType) {
    throw new ThumbnailValidationError(
      'INVALID_IMAGE_FORMAT',
      magic.error || 'Please upload a valid JPG or PNG image.'
    );
  }

  const dims = extractImageDimensions(buffer, magic.mimeType);
  const spec = validateThumbnailSpec({
    fileSizeBytes: buffer.length,
    mimeType: magic.mimeType,
    width: dims.width,
    height: dims.height,
    videoFormat: project.video_format,
  });

  if (!spec.isValid) {
    throw new ThumbnailValidationError('INVALID_THUMBNAIL', spec.errors[0]);
  }

  const stored = await storeAssetBuffer({
    buffer,
    mimeType: magic.mimeType,
    storageRoot,
  });

  const assetId = crypto.randomUUID();

  try {
    withTransaction((tx) => {
      tx.prepare(
        `UPDATE assets
         SET is_active = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE project_id = ? AND asset_type = 'thumbnail' AND is_active = 1`
      ).run(projectId);

      tx.prepare(
        `INSERT INTO assets (
           id, project_id, asset_type, source_type, original_filename,
           stored_filename, storage_path, mime_type, file_size_bytes,
           width, height, is_valid, is_active, validation_errors
         ) VALUES (?, ?, 'thumbnail', 'uploaded', ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`
      ).run(
        assetId,
        projectId,
        originalFilename,
        stored.storedFilename,
        stored.storagePath,
        magic.mimeType,
        stored.fileSizeBytes,
        dims.width,
        dims.height,
        spec.isValid ? 1 : 0,
        JSON.stringify(spec.warnings || [])
      );
    }, dbPath);
  } catch (error) {
    await deleteStoredFile(stored.storagePath, storageRoot).catch(() => {});
    throw error;
  }

  return {
    asset: getAssetById(assetId, dbPath),
    validation: spec,
  };
}

export function getAssetById(assetId, dbPath) {
  const db = getDatabase(dbPath);
  const row = db.prepare('SELECT * FROM assets WHERE id = ?').get(assetId);
  return formatAssetRow(row);
}

export function listProjectAssets(projectId, dbPath) {
  const db = getDatabase(dbPath);
  const rows = db
    .prepare(
      `SELECT * FROM assets
       WHERE project_id = ?
       ORDER BY is_active DESC, created_at DESC`
    )
    .all(projectId);
  return rows.map(formatAssetRow);
}

export function setActiveThumbnail(projectId, assetId, dbPath) {
  const db = getDatabase(dbPath);
  const target = db
    .prepare('SELECT id FROM assets WHERE id = ? AND project_id = ?')
    .get(assetId, projectId);
  if (!target) {
    throw new AssetNotFoundError();
  }

  withTransaction((tx) => {
    tx.prepare(
      `UPDATE assets
       SET is_active = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE project_id = ? AND asset_type = 'thumbnail' AND is_active = 1`
    ).run(projectId);

    tx.prepare(
      `UPDATE assets
       SET is_active = 1, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ? AND project_id = ?`
    ).run(assetId, projectId);
  }, dbPath);

  return getAssetById(assetId, dbPath);
}

export async function deleteProjectAsset(assetId, dbPath, storageRoot) {
  const existing = getAssetById(assetId, dbPath);
  if (!existing) return false;

  withTransaction((tx) => {
    tx.prepare('DELETE FROM assets WHERE id = ?').run(assetId);
  }, dbPath);

  await deleteStoredFile(existing.storage_path, storageRoot).catch(() => {});
  return true;
}
