import crypto from 'node:crypto';
import { getDatabase, withTransaction } from '@/lib/db/database';
import { deleteStoredFile } from '@/services/storage/storageService';
import { importAndInspectVideo } from '@/services/videos/videoService';

export class DuplicateVideoError extends Error {
  constructor(existingProject) {
    super('This video has already been imported into your library.');
    this.name = 'DuplicateVideoError';
    this.code = 'DUPLICATE_VIDEO';
    this.existingProject = existingProject;
  }
}

function safeJsonParse(raw, fallback) {
  if (typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function formatVideoRow(row) {
  if (!row) return null;
  return {
    ...row,
    is_valid: Boolean(row.is_valid),
    inspection_details: safeJsonParse(row.inspection_details, {}),
    validation_errors: safeJsonParse(row.validation_errors, []),
  };
}

function formatAssetRow(row) {
  if (!row) return null;
  return {
    ...row,
    is_valid: Boolean(row.is_valid),
    is_active: Boolean(row.is_active),
    validation_errors: safeJsonParse(row.validation_errors, []),
  };
}

function formatProjectRow(row, videoRow, scriptRow, metadataRow, assetRows = []) {
  if (!row) return null;
  const formattedAssets = assetRows.map(formatAssetRow);
  const activeThumbnail =
    formattedAssets.find((a) => a.asset_type === 'thumbnail' && a.is_active) || null;

  return {
    ...row,
    ai_analysis: safeJsonParse(row.ai_analysis, null),
    script_text: scriptRow?.content ?? null,
    script_source: scriptRow?.source ?? 'none',
    script_filename: scriptRow?.source_filename ?? null,
    video: formatVideoRow(videoRow),
    active_thumbnail: activeThumbnail,
    assets: formattedAssets,
    metadata: metadataRow
      ? {
          ...metadataRow,
          title_options: safeJsonParse(metadataRow.title_options, []),
          hashtags: safeJsonParse(metadataRow.hashtags, []),
          search_tags: safeJsonParse(metadataRow.search_tags, []),
          chapters: safeJsonParse(metadataRow.chapters, []),
          edited_fields: safeJsonParse(metadataRow.edited_fields, {}),
          made_for_kids: Boolean(metadataRow.made_for_kids),
        }
      : null,
  };
}

/**
 * Dashboard overview loader (server-only SQLite).
 */
export function getDashboardOverview(dbPath) {
  const db = getDatabase(dbPath);

  const projects = db
    .prepare(
      'SELECT id, title, status, video_format, updated_at FROM projects ORDER BY updated_at DESC LIMIT 50'
    )
    .all();

  const connection = db
    .prepare(
      `SELECT channel_id, channel_title, channel_handle, channel_avatar_url, status
       FROM youtube_connections WHERE status = 'connected' LIMIT 1`
    )
    .get();

  const history = db
    .prepare(
      `SELECT id, video_title, youtube_url, privacy_status, upload_status, scheduled_publish_at, published_at
       FROM publishing_history ORDER BY created_at DESC LIMIT 20`
    )
    .all();

  return {
    databaseReady: true,
    stats: {
      drafts: projects.filter((p) => p.status === 'Draft' || p.status === 'Ready').length,
      scheduled: history.filter((h) => h.scheduled_publish_at && h.upload_status !== 'Published').length,
      published: history.filter((h) => h.upload_status === 'Published').length,
      failed: projects.filter((p) => p.status === 'Failed').length,
    },
    recentDrafts: projects
      .filter((p) => p.status === 'Draft' || p.status === 'Ready')
      .slice(0, 4),
    upcomingScheduled: history
      .filter((h) => h.scheduled_publish_at && h.upload_status !== 'Published')
      .slice(0, 4),
    recentPublished: history
      .filter((h) => h.upload_status === 'Published')
      .slice(0, 4),
    channel: connection
      ? {
          connected: true,
          channelId: connection.channel_id,
          channelTitle: connection.channel_title,
          channelHandle: connection.channel_handle,
          channelAvatarUrl: connection.channel_avatar_url,
        }
      : { connected: false },
  };
}

/**
 * Lists projects with attached video and script details, supporting search, filters, and sort.
 */
export function listProjects({
  search = '',
  format = 'all',
  status = 'all',
  sort = 'newest',
  dbPath,
} = {}) {
  const db = getDatabase(dbPath);
  const whereClauses = [];
  const params = [];

  if (format && format !== 'all') {
    whereClauses.push('p.video_format = ?');
    params.push(format);
  }

  if (status && status !== 'all') {
    const statuses = status
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (statuses.length > 0) {
      whereClauses.push(`p.status IN (${statuses.map(() => '?').join(',')})`);
      params.push(...statuses);
    }
  }

  const normalizedSearch = search.trim();
  if (normalizedSearch) {
    const pattern = `%${normalizedSearch.toLowerCase()}%`;
    whereClauses.push(
      "(lower(p.title) LIKE ? OR lower(COALESCE(v.original_filename, '')) LIKE ?)"
    );
    params.push(pattern, pattern);
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';

  let orderSql = 'p.updated_at DESC';
  if (sort === 'oldest') orderSql = 'p.updated_at ASC';
  else if (sort === 'title_asc') orderSql = 'lower(p.title) ASC';
  else if (sort === 'size_desc') orderSql = 'COALESCE(v.file_size_bytes, 0) DESC';
  else if (sort === 'duration_desc') orderSql = 'COALESCE(v.duration_seconds, 0) DESC';

  const rows = db
    .prepare(
      `SELECT
         p.*,
         v.id AS v_id, v.original_filename AS v_original_filename,
         v.stored_filename AS v_stored_filename, v.storage_path AS v_storage_path,
         v.mime_type AS v_mime_type, v.file_size_bytes AS v_file_size_bytes,
         v.duration_seconds AS v_duration_seconds, v.width AS v_width, v.height AS v_height,
         v.fps AS v_fps, v.aspect_ratio AS v_aspect_ratio,
         v.video_codec AS v_video_codec, v.audio_codec AS v_audio_codec,
         v.bitrate_bps AS v_bitrate_bps, v.inspection_source AS v_inspection_source,
         v.inspection_details AS v_inspection_details, v.sha256_checksum AS v_sha256_checksum,
         v.is_valid AS v_is_valid, v.validation_errors AS v_validation_errors,
         v.created_at AS v_created_at, v.updated_at AS v_updated_at,
         s.content AS s_content, s.source AS s_source, s.source_filename AS s_source_filename
       FROM projects p
       LEFT JOIN videos v ON v.project_id = p.id
       LEFT JOIN scripts s ON s.project_id = p.id
       ${whereSql}
       ORDER BY ${orderSql}`
    )
    .all(...params);

  return rows.map((row) => {
    const projectRow = {
      id: row.id,
      title: row.title,
      status: row.status,
      video_format: row.video_format,
      user_context: row.user_context,
      ai_analysis: row.ai_analysis,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };

    const videoRow = row.v_id
      ? {
          id: row.v_id,
          project_id: row.id,
          original_filename: row.v_original_filename,
          stored_filename: row.v_stored_filename,
          storage_path: row.v_storage_path,
          mime_type: row.v_mime_type,
          file_size_bytes: row.v_file_size_bytes,
          duration_seconds: row.v_duration_seconds,
          width: row.v_width,
          height: row.v_height,
          fps: row.v_fps,
          aspect_ratio: row.v_aspect_ratio,
          video_codec: row.v_video_codec,
          audio_codec: row.v_audio_codec,
          bitrate_bps: row.v_bitrate_bps,
          inspection_source: row.v_inspection_source,
          inspection_details: row.v_inspection_details,
          sha256_checksum: row.v_sha256_checksum,
          is_valid: row.v_is_valid,
          validation_errors: row.v_validation_errors,
          created_at: row.v_created_at,
          updated_at: row.v_updated_at,
        }
      : null;

    const scriptRow = {
      content: row.s_content,
      source: row.s_source || 'none',
      source_filename: row.s_source_filename || null,
    };

    return formatProjectRow(projectRow, videoRow, scriptRow, null);
  });
}

export function getProjectById(projectId, dbPath) {
  const db = getDatabase(dbPath);
  const project = db.prepare('SELECT * FROM projects WHERE id = ?').get(projectId);
  if (!project) return null;

  const video = db.prepare('SELECT * FROM videos WHERE project_id = ?').get(projectId);
  const script = db.prepare('SELECT * FROM scripts WHERE project_id = ?').get(projectId);
  const metadata = db
    .prepare('SELECT * FROM video_metadata WHERE project_id = ?')
    .get(projectId);
  const assets = db
    .prepare(
      `SELECT * FROM assets
       WHERE project_id = ?
       ORDER BY is_active DESC, created_at DESC`
    )
    .all(projectId);

  return formatProjectRow(project, video, script, metadata, assets);
}

/**
 * Imports an MP4 file to local storage, inspects it, checks duplicates,
 * and saves project + video + script atomically in SQLite.
 */
export async function importProjectWithVideo({
  file,
  buffer,
  originalFilename,
  mimeType = 'video/mp4',
  declaredSizeBytes,
  browserSpecs = {},
  title,
  scriptText = null,
  scriptSource = 'none',
  scriptFilename = null,
  userContext = null,
  allowDuplicate = false,
  dbPath,
  storageRoot,
}) {
  const imported = await importAndInspectVideo({
    file,
    buffer,
    originalFilename,
    mimeType,
    declaredSizeBytes,
    browserSpecs,
    storageRoot,
  });

  const db = getDatabase(dbPath);
  if (!allowDuplicate && imported.stored.sha256Checksum) {
    const existing = db
      .prepare(
        `SELECT p.id, p.title, p.status, v.original_filename
         FROM videos v
         JOIN projects p ON p.id = v.project_id
         WHERE v.sha256_checksum = ?
         LIMIT 1`
      )
      .get(imported.stored.sha256Checksum);

    if (existing) {
      await deleteStoredFile(imported.stored.storagePath, storageRoot).catch(() => {});
      throw new DuplicateVideoError({
        id: existing.id,
        title: existing.title,
        status: existing.status,
        filename: existing.original_filename,
      });
    }
  }

  const projectId = crypto.randomUUID();
  const videoId = crypto.randomUUID();
  const scriptId = crypto.randomUUID();
  const cleanTitle =
    (title || '').trim() ||
    originalFilename.replace(/\.mp4$/i, '').replace(/[_-]+/g, ' ').trim() ||
    'Untitled Project';
  const cleanScript = typeof scriptText === 'string' && scriptText.trim() ? scriptText.trim() : null;
  const resolvedScriptSource = cleanScript ? scriptSource || 'manual' : 'none';

  try {
    withTransaction((tx) => {
      tx.prepare(
        `INSERT INTO projects (id, title, status, video_format, user_context)
         VALUES (?, ?, 'Draft', ?, ?)`
      ).run(
        projectId,
        cleanTitle,
        imported.metadata.videoFormat || 'shorts',
        userContext?.trim() || null
      );

      tx.prepare(
        `INSERT INTO videos (
           id, project_id, original_filename, stored_filename, storage_path, mime_type,
           file_size_bytes, duration_seconds, width, height, fps, aspect_ratio,
           video_codec, audio_codec, bitrate_bps, inspection_source, inspection_details,
           sha256_checksum, is_valid, validation_errors
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        videoId,
        projectId,
        originalFilename,
        imported.stored.storedFilename,
        imported.stored.storagePath,
        mimeType || 'video/mp4',
        imported.stored.fileSizeBytes,
        imported.metadata.durationSeconds,
        imported.metadata.width,
        imported.metadata.height,
        imported.metadata.fps,
        imported.metadata.aspectRatio,
        imported.metadata.videoCodec,
        imported.metadata.audioCodec,
        imported.metadata.bitrateBps,
        imported.metadata.inspectionSource,
        JSON.stringify(imported.metadata.inspectionDetails || {}),
        imported.stored.sha256Checksum,
        imported.metadata.isValid ? 1 : 0,
        JSON.stringify(imported.metadata.validationErrors || [])
      );

      tx.prepare(
        `INSERT INTO scripts (id, project_id, content, source, source_filename)
         VALUES (?, ?, ?, ?, ?)`
      ).run(scriptId, projectId, cleanScript, resolvedScriptSource, scriptFilename || null);
    }, dbPath);
  } catch (error) {
    await deleteStoredFile(imported.stored.storagePath, storageRoot).catch(() => {});
    throw error;
  }

  return getProjectById(projectId, dbPath);
}

/**
 * Replaces the video on an existing project and cleans up the previous local MP4 safely.
 */
export async function replaceProjectVideo({
  projectId,
  file,
  buffer,
  originalFilename,
  mimeType = 'video/mp4',
  declaredSizeBytes,
  browserSpecs = {},
  dbPath,
  storageRoot,
}) {
  const existing = getProjectById(projectId, dbPath);
  if (!existing) return null;

  const previousStoragePath = existing.video?.storage_path || null;
  const imported = await importAndInspectVideo({
    file,
    buffer,
    originalFilename,
    mimeType,
    declaredSizeBytes,
    browserSpecs,
    storageRoot,
  });

  const videoId = existing.video?.id || crypto.randomUUID();

  try {
    withTransaction((tx) => {
      tx.prepare(
        `UPDATE projects
         SET video_format = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      ).run(imported.metadata.videoFormat || 'shorts', projectId);

      tx.prepare(
        `INSERT INTO videos (
           id, project_id, original_filename, stored_filename, storage_path, mime_type,
           file_size_bytes, duration_seconds, width, height, fps, aspect_ratio,
           video_codec, audio_codec, bitrate_bps, inspection_source, inspection_details,
           sha256_checksum, is_valid, validation_errors
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(project_id) DO UPDATE SET
           original_filename = excluded.original_filename,
           stored_filename = excluded.stored_filename,
           storage_path = excluded.storage_path,
           mime_type = excluded.mime_type,
           file_size_bytes = excluded.file_size_bytes,
           duration_seconds = excluded.duration_seconds,
           width = excluded.width,
           height = excluded.height,
           fps = excluded.fps,
           aspect_ratio = excluded.aspect_ratio,
           video_codec = excluded.video_codec,
           audio_codec = excluded.audio_codec,
           bitrate_bps = excluded.bitrate_bps,
           inspection_source = excluded.inspection_source,
           inspection_details = excluded.inspection_details,
           sha256_checksum = excluded.sha256_checksum,
           is_valid = excluded.is_valid,
           validation_errors = excluded.validation_errors,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
      ).run(
        videoId,
        projectId,
        originalFilename,
        imported.stored.storedFilename,
        imported.stored.storagePath,
        mimeType || 'video/mp4',
        imported.stored.fileSizeBytes,
        imported.metadata.durationSeconds,
        imported.metadata.width,
        imported.metadata.height,
        imported.metadata.fps,
        imported.metadata.aspectRatio,
        imported.metadata.videoCodec,
        imported.metadata.audioCodec,
        imported.metadata.bitrateBps,
        imported.metadata.inspectionSource,
        JSON.stringify(imported.metadata.inspectionDetails || {}),
        imported.stored.sha256Checksum,
        imported.metadata.isValid ? 1 : 0,
        JSON.stringify(imported.metadata.validationErrors || [])
      );
    }, dbPath);
  } catch (error) {
    await deleteStoredFile(imported.stored.storagePath, storageRoot).catch(() => {});
    throw error;
  }

  if (previousStoragePath && previousStoragePath !== imported.stored.storagePath) {
    await deleteStoredFile(previousStoragePath, storageRoot).catch(() => {});
  }

  return getProjectById(projectId, dbPath);
}

/**
 * Updates project title, context, format, or script inside a single transaction.
 */
export function updateProjectDetails(projectId, patch, dbPath) {
  const existing = getProjectById(projectId, dbPath);
  if (!existing) return null;

  withTransaction((tx) => {
    const cleanTitle =
      typeof patch.title === 'string' && patch.title.trim()
        ? patch.title.trim()
        : existing.title;
    const nextFormat = patch.videoFormat || existing.video_format;
    const nextContext =
      patch.userContext !== undefined
        ? patch.userContext?.trim() || null
        : existing.user_context;

    tx.prepare(
      `UPDATE projects
       SET title = ?, video_format = ?, user_context = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`
    ).run(cleanTitle, nextFormat, nextContext, projectId);

    if (patch.scriptText !== undefined || patch.scriptSource !== undefined) {
      const nextContent =
        patch.scriptText !== undefined
          ? patch.scriptText?.trim() || null
          : existing.script_text;
      const nextSource = nextContent ? patch.scriptSource || existing.script_source || 'manual' : 'none';
      const nextFilename =
        patch.scriptFilename !== undefined ? patch.scriptFilename : existing.script_filename;

      tx.prepare(
        `INSERT INTO scripts (id, project_id, content, source, source_filename)
         VALUES (?, ?, ?, ?, ?)
         ON CONFLICT(project_id) DO UPDATE SET
           content = excluded.content,
           source = excluded.source,
           source_filename = excluded.source_filename,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
      ).run(crypto.randomUUID(), projectId, nextContent, nextSource, nextFilename || null);
    }
  }, dbPath);

  return getProjectById(projectId, dbPath);
}

/**
 * Deletes a project from SQLite and removes its stored video and asset files from disk.
 */
export async function deleteProject(projectId, dbPath, storageRoot) {
  const db = getDatabase(dbPath);
  const existing = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
  if (!existing) return false;

  const videoRow = db
    .prepare('SELECT storage_path FROM videos WHERE project_id = ?')
    .get(projectId);
  const assetRows = db
    .prepare('SELECT storage_path FROM assets WHERE project_id = ?')
    .all(projectId);

  withTransaction((tx) => {
    tx.prepare('DELETE FROM projects WHERE id = ?').run(projectId);
  }, dbPath);

  const filesToDelete = [
    videoRow?.storage_path,
    ...assetRows.map((a) => a.storage_path),
  ].filter(Boolean);

  await Promise.all(
    filesToDelete.map((relPath) => deleteStoredFile(relPath, storageRoot).catch(() => {}))
  );

  return true;
}
