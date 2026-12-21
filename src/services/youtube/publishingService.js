import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import { getDatabase, withTransaction } from '@/lib/db/database';
import { getServerEnv } from '@/lib/env';
import { validatePublishInput } from '@/lib/validation/publishRules';
import { redactSensitiveText } from '@/services/security/redact';
import {
  cleanupDirectTempSession,
  getDirectTempSession,
} from '@/services/storage/directTempStorage';
import { resolveSafeStoragePath, statStoredFile } from '@/services/storage/storageService';
import {
  hasUploadPermission,
  refreshYouTubeAccessToken,
  YouTubeOAuthError,
  YouTubeOAuthNotConfiguredError,
  YouTubeTokenExpiredError,
} from '@/services/youtube/oauthService';

const YOUTUBE_RESUMABLE_UPLOAD_ENDPOINT =
  'https://www.googleapis.com/upload/youtube/v3/videos';
const YOUTUBE_VIDEOS_STATUS_ENDPOINT =
  'https://www.googleapis.com/youtube/v3/videos';
const YOUTUBE_THUMBNAILS_SET_ENDPOINT =
  'https://www.googleapis.com/upload/youtube/v3/thumbnails/set';

const CHUNK_ALIGNMENT_BYTES = 256 * 1024;
const activeExecutionIds = new Set();

export class PublishingError extends Error {
  constructor(code, message, status = 400, recoverable = false) {
    super(message);
    this.name = 'PublishingError';
    this.code = code;
    this.status = status;
    this.recoverable = recoverable;
  }
}

function parseJsonArray(raw) {
  try {
    const parsed = JSON.parse(raw || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function computeChunkSize(configuredChunkBytes) {
  const numeric = Number(configuredChunkBytes) || 8 * 1024 * 1024;
  if (numeric < CHUNK_ALIGNMENT_BYTES) {
    // Allow smaller explicit test chunk overrides while keeping default >= 256 KiB aligned
    return Math.max(1024, Math.floor(numeric));
  }
  return Math.floor(numeric / CHUNK_ALIGNMENT_BYTES) * CHUNK_ALIGNMENT_BYTES;
}

function parseRangeLastByte(rangeHeader) {
  if (!rangeHeader || typeof rangeHeader !== 'string') return null;
  const match = rangeHeader.match(/bytes=0-(\d+)/i);
  if (!match) return null;
  const last = Number(match[1]);
  return Number.isFinite(last) && last >= 0 ? last : null;
}

function mapYouTubeError(statusCode, payload = {}, fallbackCode = 'YOUTUBE_UPLOAD_FAILED') {
  const apiError = payload?.error || {};
  const firstReason = Array.isArray(apiError.errors) ? apiError.errors[0]?.reason : '';
  const safeDetail = redactSensitiveText(apiError.message || '');

  if (statusCode === 401) {
    return {
      code: 'YOUTUBE_TOKEN_EXPIRED',
      message:
        'Your YouTube connection expired or was revoked. Please reconnect your channel and retry.',
      recoverable: true,
    };
  }

  if (statusCode === 403) {
    if (
      firstReason === 'quotaExceeded' ||
      firstReason === 'dailyLimitExceeded' ||
      firstReason === 'uploadLimitExceeded' ||
      /quota/i.test(safeDetail)
    ) {
      return {
        code: 'YOUTUBE_QUOTA_EXCEEDED',
        message:
          'Daily YouTube publishing limit reached. Wait until your daily limit resets before retrying.',
        recoverable: true,
      };
    }

    if (
      firstReason === 'insufficientPermissions' ||
      firstReason === 'forbidden' ||
      /insufficient|permission|scope/i.test(safeDetail)
    ) {
      return {
        code: 'YOUTUBE_PERMISSION_UPGRADE_REQUIRED',
        message:
          'Publishing permission is missing. Reconnect your YouTube channel and approve video uploads.',
        recoverable: true,
      };
    }

    return {
      code: 'YOUTUBE_ACCESS_DENIED',
      message:
        'YouTube rejected this request because your channel or project permissions do not allow it.',
      recoverable: false,
    };
  }

  if (statusCode === 400) {
    if (/publishAt/i.test(safeDetail)) {
      return {
        code: 'INVALID_SCHEDULE_TIME',
        message:
          'YouTube did not accept the scheduled publication time. Choose a Private video with a valid future date and time.',
        recoverable: false,
      };
    }
    return {
      code: 'YOUTUBE_INVALID_METADATA',
      message:
        'YouTube did not accept some video details. Review the title, description, tags, and category, then try again.',
      recoverable: false,
    };
  }

  if (statusCode >= 500 || statusCode === 429) {
    return {
      code: 'YOUTUBE_TEMPORARY_ERROR',
      message:
        'YouTube experienced a temporary interruption during upload. Click Retry to continue cleanly.',
      recoverable: true,
    };
  }

  return {
    code: fallbackCode,
    message:
      'Something went wrong while communicating with YouTube. You can safely retry without creating a duplicate video.',
    recoverable: true,
  };
}

function serializeJobRow(row) {
  if (!row) return null;
  const totalBytes = row.total_bytes ? Number(row.total_bytes) : 0;
  const bytesUploaded = row.bytes_uploaded ? Number(row.bytes_uploaded) : 0;
  const progressPercent =
    totalBytes > 0
      ? Math.min(100, Math.round((bytesUploaded / totalBytes) * 100))
      : 0;

  return {
    id: row.id,
    projectId: row.project_id || null,
    isDirect: Boolean(row.is_direct),
    tempSessionId: row.temp_session_id || null,
    sourceFilename: row.source_filename || null,
    videoId: row.h_video_id || null,
    youtubeConnectionId: row.youtube_connection_id,
    status: row.status,
    historyStatus: row.h_upload_status || row.status,
    privacyStatus: row.privacy_status,
    madeForKids: Boolean(row.made_for_kids),
    scheduledPublishAt: row.scheduled_publish_at || null,
    scheduledTimezone: row.scheduled_timezone || null,
    playlistId: row.playlist_id || null,
    thumbnailAssetId: row.thumbnail_asset_id || null,
    publishTitle: row.publish_title || row.h_video_title || '',
    publishDescription: row.publish_description || '',
    publishTags: parseJsonArray(row.publish_tags),
    publishCategoryId: row.publish_category_id || '27',
    bytesUploaded,
    totalBytes,
    progressPercent,
    youtubeVideoId: row.youtube_video_id || null,
    youtubeUrl: row.youtube_video_id
      ? `https://www.youtube.com/watch?v=${row.youtube_video_id}`
      : null,
    processingStatus: row.processing_status || null,
    thumbnailStatus: row.thumbnail_status || 'pending',
    lastErrorCode: row.last_error_code || null,
    lastErrorMessage: row.last_error_message || null,
    attemptCount: Number(row.attempt_count || 0),
    createdAt: row.created_at,
    completedAt: row.completed_at || null,
    updatedAt: row.updated_at,
    canRetry:
      row.status === 'Failed' ||
      (Boolean(row.youtube_video_id) && row.thumbnail_status === 'failed'),
  };
}

function getRawJobWithHistory(jobId, dbPath) {
  const db = getDatabase(dbPath);
  return db
    .prepare(
      `SELECT j.*,
              h.video_id AS h_video_id,
              h.video_title AS h_video_title,
              h.upload_status AS h_upload_status,
              h.youtube_url AS h_youtube_url,
              h.published_at AS h_published_at,
              h.completed_at AS h_completed_at
       FROM publishing_jobs j
       LEFT JOIN publishing_history h ON h.publishing_job_id = j.id
       WHERE j.id = ?`
    )
    .get(jobId);
}

export function getPublishingJobById(jobId, dbPath) {
  const row = getRawJobWithHistory(jobId, dbPath);
  return serializeJobRow(row);
}

export function listPublishingHistory({
  status = 'all',
  date = '',
  search = '',
  limit = 100,
  dbPath,
} = {}) {
  const db = getDatabase(dbPath);
  const whereClauses = [];
  const params = [];

  if (status && status !== 'all') {
    whereClauses.push('h.upload_status = ?');
    params.push(status);
  }

  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date.trim())) {
    whereClauses.push("substr(COALESCE(h.published_at, h.scheduled_publish_at, h.created_at), 1, 10) = ?");
    params.push(date.trim());
  }

  if (search && search.trim()) {
    const pattern = `%${search.trim().toLowerCase()}%`;
    whereClauses.push(
      "(lower(h.video_title) LIKE ? OR lower(h.source_filename) LIKE ? OR lower(COALESCE(h.youtube_video_id, '')) LIKE ?)"
    );
    params.push(pattern, pattern, pattern);
  }

  const whereSql = whereClauses.length > 0 ? `WHERE ${whereClauses.join(' AND ')}` : '';
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 100));

  const rows = db
    .prepare(
      `SELECT h.*,
              j.status AS job_status,
              j.thumbnail_asset_id,
              j.resumable_session_uri,
              j.processing_status,
              j.last_error_code,
              j.last_error_message,
              j.attempt_count,
              j.scheduled_timezone,
              j.made_for_kids,
              p.video_format,
              v.storage_path AS video_storage_path
       FROM publishing_history h
       LEFT JOIN publishing_jobs j ON j.id = h.publishing_job_id
       LEFT JOIN projects p ON p.id = h.project_id
       LEFT JOIN videos v ON v.id = h.video_id
       ${whereSql}
       ORDER BY h.created_at DESC
       LIMIT ?`
    )
    .all(...params, safeLimit);

  return rows.map((row) => {
    const totalBytes = row.total_bytes ? Number(row.total_bytes) : 0;
    const bytesUploaded = row.bytes_uploaded ? Number(row.bytes_uploaded) : 0;
    const progressPercent =
      totalBytes > 0
        ? Math.min(100, Math.round((bytesUploaded / totalBytes) * 100))
        : row.upload_status === 'Published' || row.upload_status === 'Scheduled'
          ? 100
          : 0;

    return {
      id: row.id,
      projectId: row.project_id || null,
      isDirect: Boolean(row.is_direct),
      videoId: row.video_id || null,
      publishingJobId: row.publishing_job_id || null,
      videoTitle: row.video_title,
      sourceFilename: row.source_filename,
      thumbnailSnapshotPath: row.thumbnail_snapshot_path || null,
      thumbnailAssetId: row.thumbnail_asset_id || null,
      youtubeVideoId: row.youtube_video_id || null,
      youtubeUrl: row.youtube_url || null,
      privacyStatus: row.privacy_status,
      uploadStatus: row.upload_status,
      thumbnailStatus: row.thumbnail_status,
      bytesUploaded,
      totalBytes,
      progressPercent,
      processingStatus: row.processing_status || null,
      scheduledPublishAt: row.scheduled_publish_at || null,
      scheduledTimezone: row.scheduled_timezone || null,
      publishedAt: row.published_at || null,
      completedAt: row.completed_at || null,
      errorDetails: row.last_error_message || row.error_details || null,
      errorCode: row.last_error_code || null,
      attemptCount: Number(row.attempt_count || 0),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      canRetry:
        Boolean(row.publishing_job_id) &&
        (row.upload_status === 'Failed' ||
          row.job_status === 'Failed' ||
          (Boolean(row.youtube_video_id) && row.thumbnail_status === 'failed')),
    };
  });
}

function updateJobAndHistory({
  jobId,
  projectId,
  jobPatch = {},
  historyPatch = {},
  projectStatus,
  dbPath,
}) {
  withTransaction((tx) => {
    const jobCols = Object.keys(jobPatch);
    if (jobCols.length > 0) {
      const sets = jobCols.map((col) => `${col} = ?`).join(', ');
      tx.prepare(
        `UPDATE publishing_jobs
         SET ${sets}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      ).run(...jobCols.map((col) => jobPatch[col]), jobId);
    }

    const histCols = Object.keys(historyPatch);
    if (histCols.length > 0) {
      const sets = histCols.map((col) => `${col} = ?`).join(', ');
      tx.prepare(
        `UPDATE publishing_history
         SET ${sets}, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE publishing_job_id = ?`
      ).run(...histCols.map((col) => historyPatch[col]), jobId);
    }

    if (projectStatus && projectId) {
      tx.prepare(
        `UPDATE projects
         SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      ).run(projectStatus, projectId);
    }
  }, dbPath);
}

async function initiateResumableUploadSession({
  accessToken,
  totalBytes,
  mimeType,
  title,
  description,
  tags,
  categoryId,
  privacyStatus,
  madeForKids,
  scheduledPublishAt,
  fetchImpl,
}) {
  const url = new URL(YOUTUBE_RESUMABLE_UPLOAD_ENDPOINT);
  url.searchParams.set('uploadType', 'resumable');
  url.searchParams.set('part', 'snippet,status');

  const statusBody = {
    privacyStatus,
    selfDeclaredMadeForKids: Boolean(madeForKids),
  };
  if (scheduledPublishAt) {
    statusBody.privacyStatus = 'private';
    statusBody.publishAt = scheduledPublishAt;
  }

  const body = {
    snippet: {
      title,
      description,
      tags,
      categoryId,
    },
    status: statusBody,
  };

  let response;
  try {
    response = await fetchImpl(url.toString(), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Length': String(totalBytes),
        'X-Upload-Content-Type': mimeType || 'video/mp4',
      },
      body: JSON.stringify(body),
      cache: 'no-store',
    });
  } catch {
    throw new PublishingError(
      'YOUTUBE_NETWORK_ERROR',
      'Could not reach YouTube to start your upload. Check your connection and retry.',
      502,
      true
    );
  }

  if (!response.ok) {
    let payload = {};
    try {
      payload = await response.json();
    } catch {
      payload = {};
    }
    const mapped = mapYouTubeError(response.status, payload, 'UPLOAD_INIT_FAILED');
    throw new PublishingError(
      mapped.code,
      mapped.message,
      response.status,
      mapped.recoverable
    );
  }

  const sessionUri = response.headers.get('location') || response.headers.get('Location');
  if (!sessionUri) {
    throw new PublishingError(
      'MISSING_RESUMABLE_LOCATION',
      'YouTube did not provide a resumable upload session address. Please try again.',
      502,
      true
    );
  }

  return sessionUri;
}

async function queryResumableUploadOffset({
  sessionUri,
  totalBytes,
  fetchImpl,
}) {
  try {
    const res = await fetchImpl(sessionUri, {
      method: 'PUT',
      headers: {
        'Content-Length': '0',
        'Content-Range': `bytes */${totalBytes}`,
      },
      cache: 'no-store',
    });

    if (res.status === 308) {
      const lastByte = parseRangeLastByte(
        res.headers.get('range') || res.headers.get('Range')
      );
      return { state: 'incomplete', nextOffset: lastByte === null ? 0 : lastByte + 1 };
    }

    if (res.status === 200 || res.status === 201) {
      let payload = {};
      try {
        payload = await res.json();
      } catch {
        payload = {};
      }
      return { state: 'completed', videoResource: payload };
    }

    if (res.status === 404 || res.status === 410) {
      return { state: 'expired' };
    }

    return { state: 'unknown' };
  } catch {
    return { state: 'network_error' };
  }
}

async function uploadVideoChunksFromDisk({
  jobId,
  projectId,
  sessionUri,
  videoStoragePath,
  totalBytes,
  mimeType,
  startOffset = 0,
  chunkBytes,
  fetchImpl,
  storageRoot,
  dbPath,
}) {
  const fullPath = resolveSafeStoragePath(videoStoragePath, storageRoot);
  const fileHandle = await fsp.open(fullPath, 'r');
  let offset = Math.max(0, Math.min(startOffset, totalBytes));
  let uploadedVideoResource = null;

  try {
    while (offset < totalBytes) {
      const remaining = totalBytes - offset;
      const currentLength = Math.min(chunkBytes, remaining);
      const chunkBuffer = Buffer.allocUnsafe(currentLength);
      const { bytesRead } = await fileHandle.read(
        chunkBuffer,
        0,
        currentLength,
        offset
      );

      if (bytesRead <= 0) {
        throw new PublishingError(
          'LOCAL_FILE_READ_FAILED',
          'Could not finish reading the video file from local storage.',
          500,
          true
        );
      }

      const slice =
        bytesRead === currentLength ? chunkBuffer : chunkBuffer.subarray(0, bytesRead);
      const endByte = offset + bytesRead - 1;

      let chunkRes;
      try {
        chunkRes = await fetchImpl(sessionUri, {
          method: 'PUT',
          headers: {
            'Content-Type': mimeType || 'video/mp4',
            'Content-Length': String(bytesRead),
            'Content-Range': `bytes ${offset}-${endByte}/${totalBytes}`,
          },
          body: slice,
          cache: 'no-store',
        });
      } catch {
        throw new PublishingError(
          'YOUTUBE_NETWORK_ERROR',
          'Upload paused because the connection dropped. Click Retry to resume from your saved progress.',
          502,
          true
        );
      }

      if (chunkRes.status === 308) {
        const confirmedLast = parseRangeLastByte(
          chunkRes.headers.get('range') || chunkRes.headers.get('Range')
        );
        offset = confirmedLast !== null ? confirmedLast + 1 : offset + bytesRead;
        updateJobAndHistory({
          jobId,
          projectId,
          jobPatch: { bytes_uploaded: offset },
          historyPatch: { bytes_uploaded: offset },
          dbPath,
        });
        continue;
      }

      if (chunkRes.status === 200 || chunkRes.status === 201) {
        let payload = {};
        try {
          payload = await chunkRes.json();
        } catch {
          payload = {};
        }
        if (!payload?.id) {
          throw new PublishingError(
            'MISSING_VIDEO_ID',
            'YouTube finished receiving the upload but did not return a video ID.',
            502,
            true
          );
        }
        uploadedVideoResource = payload;
        offset = totalBytes;
        break;
      }

      let errPayload = {};
      try {
        errPayload = await chunkRes.json();
      } catch {
        errPayload = {};
      }
      const mapped = mapYouTubeError(chunkRes.status, errPayload, 'CHUNK_UPLOAD_FAILED');
      throw new PublishingError(
        mapped.code,
        mapped.message,
        chunkRes.status,
        mapped.recoverable
      );
    }
  } finally {
    await fileHandle.close();
  }

  return uploadedVideoResource;
}

async function fetchYouTubeVideoState({
  videoId,
  accessToken,
  fetchImpl,
}) {
  const url = new URL(YOUTUBE_VIDEOS_STATUS_ENDPOINT);
  url.searchParams.set('part', 'status,processingDetails');
  url.searchParams.set('id', videoId);

  let response;
  try {
    response = await fetchImpl(url.toString(), {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
      cache: 'no-store',
    });
  } catch {
    throw new PublishingError(
      'YOUTUBE_NETWORK_ERROR',
      'Could not verify video processing status with YouTube right now.',
      502,
      true
    );
  }

  if (!response.ok) {
    let payload = {};
    try {
      payload = await response.json();
    } catch {
      payload = {};
    }
    const mapped = mapYouTubeError(response.status, payload, 'STATUS_CHECK_FAILED');
    throw new PublishingError(
      mapped.code,
      mapped.message,
      response.status,
      mapped.recoverable
    );
  }

  const data = await response.json();
  const item = Array.isArray(data.items) ? data.items[0] : null;
  if (!item) {
    return {
      processingStatus: 'processing',
      uploadStatus: 'uploaded',
      privacyStatus: null,
      publishAt: null,
      failureReason: null,
    };
  }

  return {
    processingStatus:
      item.processingDetails?.processingStatus ||
      (item.status?.uploadStatus === 'processed' ? 'succeeded' : 'processing'),
    uploadStatus: item.status?.uploadStatus || 'uploaded',
    privacyStatus: item.status?.privacyStatus || null,
    publishAt: item.status?.publishAt || null,
    failureReason:
      item.status?.failureReason ||
      item.status?.rejectionReason ||
      item.processingDetails?.processingFailureReason ||
      null,
  };
}

async function uploadThumbnailToYouTube({
  youtubeVideoId,
  assetRow,
  accessToken,
  fetchImpl,
  storageRoot,
}) {
  const fullPath = resolveSafeStoragePath(assetRow.storage_path, storageRoot);
  const buffer = await fsp.readFile(fullPath);
  const url = new URL(YOUTUBE_THUMBNAILS_SET_ENDPOINT);
  url.searchParams.set('videoId', youtubeVideoId);

  let response;
  try {
    response = await fetchImpl(url.toString(), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': assetRow.mime_type || 'image/jpeg',
        'Content-Length': String(buffer.length),
      },
      body: buffer,
      cache: 'no-store',
    });
  } catch {
    throw new PublishingError(
      'THUMBNAIL_UPLOAD_FAILED',
      'Video uploaded to YouTube, but the custom thumbnail upload was interrupted. Retry thumbnail upload without re-uploading the video.',
      502,
      true
    );
  }

  if (!response.ok) {
    let payload = {};
    try {
      payload = await response.json();
    } catch {
      payload = {};
    }
    const mapped = mapYouTubeError(response.status, payload, 'THUMBNAIL_UPLOAD_FAILED');
    throw new PublishingError(
      'THUMBNAIL_UPLOAD_FAILED',
      mapped.code === 'YOUTUBE_QUOTA_EXCEEDED'
        ? mapped.message
        : 'Video uploaded to YouTube, but the custom thumbnail could not be attached. Check channel verification for custom thumbnails or retry thumbnail upload.',
      response.status,
      true
    );
  }

  return true;
}

/**
 * Executes upload, processing confirmation, and thumbnail attachment for an existing job.
 * Prevents duplicate uploads by reusing `resumable_session_uri` and skipping upload when `youtube_video_id` already exists.
 */
export async function executePublishingJob(
  jobId,
  {
    fetchImpl = fetch,
    rawEnv = process.env,
    dbPath,
    storageRoot,
    maxProcessingChecks = 3,
    processingPollDelayMs = 0,
  } = {}
) {
  if (activeExecutionIds.has(jobId)) {
    return getPublishingJobById(jobId, dbPath);
  }
  activeExecutionIds.add(jobId);

  try {
    const db = getDatabase(dbPath);
    const job = db.prepare('SELECT * FROM publishing_jobs WHERE id = ?').get(jobId);
    if (!job) {
      throw new PublishingError('JOB_NOT_FOUND', 'Publishing job could not be found.', 404);
    }

    const isDirect = Boolean(job.is_direct);
    const projectRow = job.project_id
      ? db.prepare('SELECT id, title FROM projects WHERE id = ?').get(job.project_id)
      : null;
    const videoRow = isDirect
      ? {
          storage_path: job.temp_storage_path,
          mime_type: job.source_mime_type || 'video/mp4',
          original_filename: job.source_filename || 'video.mp4',
        }
      : db.prepare('SELECT * FROM videos WHERE project_id = ?').get(job.project_id);

    if ((!isDirect && !projectRow) || !videoRow || !videoRow.storage_path) {
      throw new PublishingError(
        'VIDEO_NOT_FOUND',
        isDirect
          ? 'The temporary video file is no longer available. Please select your video again.'
          : 'Local video file could not be located for this project.',
        404
      );
    }

    let accessToken;
    try {
      const refreshed = await refreshYouTubeAccessToken({
        connectionId: job.youtube_connection_id,
        fetchImpl,
        rawEnv,
        dbPath,
      });
      accessToken = refreshed.accessToken;
    } catch (error) {
      const message =
        error instanceof YouTubeTokenExpiredError
          ? error.message
          : error instanceof YouTubeOAuthNotConfiguredError
            ? 'YouTube connection setup is incomplete.'
            : error instanceof YouTubeOAuthError
              ? error.message
              : 'Could not verify your YouTube authorization right now.';

      updateJobAndHistory({
        jobId,
        projectId: job.project_id,
        jobPatch: {
          status: 'Failed',
          last_error_code: error?.code || 'YOUTUBE_AUTH_FAILED',
          last_error_message: message,
        },
        historyPatch: {
          upload_status: 'Failed',
          error_details: message,
        },
        projectStatus: 'Failed',
        dbPath,
      });
      return getPublishingJobById(jobId, dbPath);
    }

    const env = getServerEnv(rawEnv);
    const chunkBytes = computeChunkSize(env.YOUTUBE_UPLOAD_CHUNK_BYTES);

    let youtubeVideoId = job.youtube_video_id;

    // STEP 1: Resumable Video Upload (skipped completely if youtube_video_id already exists!)
    if (!youtubeVideoId) {
      let totalBytes = job.total_bytes ? Number(job.total_bytes) : 0;
      if (!totalBytes) {
        try {
          const stat = await statStoredFile(videoRow.storage_path, storageRoot);
          totalBytes = stat.size;
        } catch {
          updateJobAndHistory({
            jobId,
            projectId: job.project_id,
            jobPatch: {
              status: 'Failed',
              last_error_code: 'LOCAL_FILE_MISSING',
              last_error_message:
                'The local video file is no longer available. Please choose the video again.',
            },
            historyPatch: {
              upload_status: 'Failed',
              error_details:
                'The local video file is no longer available. Please choose the video again.',
            },
            projectStatus: job.project_id ? 'Failed' : undefined,
            dbPath,
          });
          return getPublishingJobById(jobId, dbPath);
        }
      }

      let sessionUri = job.resumable_session_uri;
      let startOffset = Number(job.bytes_uploaded || 0);

      if (sessionUri) {
        const check = await queryResumableUploadOffset({
          sessionUri,
          totalBytes,
          fetchImpl,
        });
        if (check.state === 'incomplete') {
          startOffset = check.nextOffset;
        } else if (check.state === 'completed' && check.videoResource?.id) {
          youtubeVideoId = check.videoResource.id;
          const youtubeUrl = `https://www.youtube.com/watch?v=${youtubeVideoId}`;
          updateJobAndHistory({
            jobId,
            projectId: job.project_id,
            jobPatch: {
              youtube_video_id: youtubeVideoId,
              bytes_uploaded: totalBytes,
              status: 'Processing',
              processing_status: 'processing',
            },
            historyPatch: {
              youtube_video_id: youtubeVideoId,
              youtube_url: youtubeUrl,
              bytes_uploaded: totalBytes,
              upload_status: 'Processing',
            },
            projectStatus: 'Processing',
            dbPath,
          });
        } else if (check.state === 'expired') {
          sessionUri = null;
          startOffset = 0;
          updateJobAndHistory({
            jobId,
            projectId: job.project_id,
            jobPatch: { resumable_session_uri: null, bytes_uploaded: 0 },
            historyPatch: { bytes_uploaded: 0 },
            dbPath,
          });
        }
      }

      if (!youtubeVideoId) {
        try {
          if (!sessionUri) {
            const tags = parseJsonArray(job.publish_tags);
            sessionUri = await initiateResumableUploadSession({
              accessToken,
              totalBytes,
              mimeType: videoRow.mime_type,
              title: job.publish_title || projectRow?.title || videoRow.original_filename || 'Untitled Video',
              description: job.publish_description || '',
              tags,
              categoryId: job.publish_category_id || '27',
              privacyStatus: job.privacy_status,
              madeForKids: Boolean(job.made_for_kids),
              scheduledPublishAt: job.scheduled_publish_at || null,
              fetchImpl,
            });

            updateJobAndHistory({
              jobId,
              projectId: job.project_id,
              jobPatch: {
                resumable_session_uri: sessionUri,
                total_bytes: totalBytes,
                status: 'Uploading',
                last_error_code: null,
                last_error_message: null,
              },
              historyPatch: {
                total_bytes: totalBytes,
                upload_status: 'Uploading',
                error_details: null,
              },
              projectStatus: 'Uploading',
              dbPath,
            });
          }

          const uploadedResource = await uploadVideoChunksFromDisk({
            jobId,
            projectId: job.project_id,
            sessionUri,
            videoStoragePath: videoRow.storage_path,
            totalBytes,
            mimeType: videoRow.mime_type,
            startOffset,
            chunkBytes,
            fetchImpl,
            storageRoot,
            dbPath,
          });

          youtubeVideoId = uploadedResource.id;
          const youtubeUrl = `https://www.youtube.com/watch?v=${youtubeVideoId}`;

          updateJobAndHistory({
            jobId,
            projectId: job.project_id,
            jobPatch: {
              youtube_video_id: youtubeVideoId,
              bytes_uploaded: totalBytes,
              status: 'Processing',
              processing_status: 'processing',
              last_error_code: null,
              last_error_message: null,
            },
            historyPatch: {
              youtube_video_id: youtubeVideoId,
              youtube_url: youtubeUrl,
              bytes_uploaded: totalBytes,
              upload_status: 'Processing',
              error_details: null,
            },
            projectStatus: 'Processing',
            dbPath,
          });
        } catch (error) {
          const code = error?.code || 'YOUTUBE_UPLOAD_FAILED';
          const msg =
            error instanceof PublishingError
              ? error.message
              : 'Video upload was interrupted. You can retry safely.';
          updateJobAndHistory({
            jobId,
            projectId: job.project_id,
            jobPatch: {
              status: 'Failed',
              last_error_code: code,
              last_error_message: msg,
            },
            historyPatch: {
              upload_status: 'Failed',
              error_details: msg,
            },
            projectStatus: 'Failed',
            dbPath,
          });
          return getPublishingJobById(jobId, dbPath);
        }
      }
    }

    // STEP 2: Confirm YouTube processing status before claiming Published / Scheduled
    let ytState = {
      processingStatus: 'processing',
      uploadStatus: 'uploaded',
      privacyStatus: job.privacy_status,
      publishAt: job.scheduled_publish_at || null,
    };

    try {
      const checks = Math.max(1, maxProcessingChecks);
      for (let i = 0; i < checks; i += 1) {
        ytState = await fetchYouTubeVideoState({
          videoId: youtubeVideoId,
          accessToken,
          fetchImpl,
        });
        if (
          ytState.processingStatus === 'succeeded' ||
          ytState.uploadStatus === 'processed' ||
          ytState.processingStatus === 'failed' ||
          ytState.processingStatus === 'terminated' ||
          ytState.uploadStatus === 'failed' ||
          ytState.uploadStatus === 'rejected'
        ) {
          break;
        }
        if (i < checks - 1 && processingPollDelayMs > 0) {
          await new Promise((r) => setTimeout(r, processingPollDelayMs));
        }
      }
    } catch (error) {
      const msg =
        error instanceof PublishingError
          ? error.message
          : 'Could not verify processing status on YouTube.';
      updateJobAndHistory({
        jobId,
        projectId: job.project_id,
        jobPatch: {
          status: 'Failed',
          last_error_code: error?.code || 'STATUS_CHECK_FAILED',
          last_error_message: msg,
        },
        historyPatch: {
          upload_status: 'Failed',
          error_details: msg,
        },
        projectStatus: 'Failed',
        dbPath,
      });
      return getPublishingJobById(jobId, dbPath);
    }

    if (
      ytState.processingStatus === 'failed' ||
      ytState.processingStatus === 'terminated' ||
      ytState.uploadStatus === 'failed' ||
      ytState.uploadStatus === 'rejected'
    ) {
      const msg =
        'YouTube could not finish processing this video. Check video format requirements and try uploading a new export.';
      updateJobAndHistory({
        jobId,
        projectId: job.project_id,
        jobPatch: {
          status: 'Failed',
          processing_status: ytState.processingStatus || 'failed',
          last_error_code: 'YOUTUBE_PROCESSING_FAILED',
          last_error_message: msg,
        },
        historyPatch: {
          upload_status: 'Failed',
          error_details: msg,
        },
        projectStatus: 'Failed',
        dbPath,
      });
      return getPublishingJobById(jobId, dbPath);
    }

    // Never falsely report Published/Scheduled while YouTube still reports Processing
    const isProcessingComplete =
      ytState.processingStatus === 'succeeded' ||
      ytState.uploadStatus === 'processed';

    if (!isProcessingComplete) {
      updateJobAndHistory({
        jobId,
        projectId: job.project_id,
        jobPatch: {
          status: 'Processing',
          processing_status: ytState.processingStatus || 'processing',
          last_error_code: null,
          last_error_message: null,
        },
        historyPatch: {
          upload_status: 'Processing',
          error_details: null,
        },
        projectStatus: 'Processing',
        dbPath,
      });
      return getPublishingJobById(jobId, dbPath);
    }

    // STEP 3: Attach custom thumbnail (only after processing finished; handles failure independently)
    const freshJob = db.prepare('SELECT * FROM publishing_jobs WHERE id = ?').get(jobId);
    let finalThumbnailStatus = freshJob.thumbnail_status || 'skipped';

    const wantsThumbnail =
      (freshJob.thumbnail_asset_id || freshJob.temp_thumbnail_path) &&
      freshJob.thumbnail_status !== 'uploaded';

    if (wantsThumbnail) {
      let assetRow = null;
      if (freshJob.temp_thumbnail_path) {
        assetRow = {
          storage_path: freshJob.temp_thumbnail_path,
          mime_type: freshJob.temp_thumbnail_mime || 'image/jpeg',
        };
      } else if (freshJob.thumbnail_asset_id) {
        assetRow = db
          .prepare('SELECT * FROM assets WHERE id = ? AND project_id = ?')
          .get(freshJob.thumbnail_asset_id, freshJob.project_id);
      }

      if (assetRow) {
        try {
          await uploadThumbnailToYouTube({
            youtubeVideoId,
            assetRow,
            accessToken,
            fetchImpl,
            storageRoot,
          });
          finalThumbnailStatus = 'uploaded';
        } catch (error) {
          const msg =
            error instanceof PublishingError
              ? error.message
              : 'Video uploaded to YouTube, but thumbnail upload failed.';
          updateJobAndHistory({
            jobId,
            projectId: freshJob.project_id,
            jobPatch: {
              status: 'Failed',
              processing_status: ytState.processingStatus,
              thumbnail_status: 'failed',
              last_error_code: error?.code || 'THUMBNAIL_UPLOAD_FAILED',
              last_error_message: msg,
            },
            historyPatch: {
              upload_status: 'Failed',
              thumbnail_status: 'failed',
              error_details: msg,
            },
            projectStatus: freshJob.project_id ? 'Failed' : undefined,
            dbPath,
          });
          return getPublishingJobById(jobId, dbPath);
        }
      } else {
        finalThumbnailStatus = 'skipped';
      }
    } else if (!freshJob.thumbnail_asset_id && !freshJob.temp_thumbnail_path) {
      finalThumbnailStatus = 'skipped';
    }

    // Confirm scheduling truthfully: only promise Scheduled when YouTube accepted/confirmed publishAt (or private scheduled status)
    if (freshJob.scheduled_publish_at && ytState.publishAt === null) {
      const msg =
        'Your video uploaded to YouTube as Private, but YouTube did not confirm the scheduled publish time. Check visibility settings in YouTube Studio.';
      updateJobAndHistory({
        jobId,
        projectId: freshJob.project_id,
        jobPatch: {
          status: 'Failed',
          processing_status: ytState.processingStatus,
          thumbnail_status: finalThumbnailStatus,
          last_error_code: 'SCHEDULE_NOT_CONFIRMED',
          last_error_message: msg,
        },
        historyPatch: {
          upload_status: 'Failed',
          thumbnail_status: finalThumbnailStatus,
          error_details: msg,
        },
        projectStatus: 'Failed',
        dbPath,
      });
      return getPublishingJobById(jobId, dbPath);
    }

    const nowIso = new Date().toISOString();
    const youtubeUrl = `https://www.youtube.com/watch?v=${youtubeVideoId}`;
    const finalHistoryStatus = freshJob.scheduled_publish_at ? 'Scheduled' : 'Published';

    updateJobAndHistory({
      jobId,
      projectId: freshJob.project_id,
      jobPatch: {
        status: 'Published',
        processing_status: ytState.processingStatus || 'succeeded',
        thumbnail_status: finalThumbnailStatus,
        last_error_code: null,
        last_error_message: null,
        completed_at: nowIso,
      },
      historyPatch: {
        youtube_video_id: youtubeVideoId,
        youtube_url: youtubeUrl,
        upload_status: finalHistoryStatus,
        thumbnail_status: finalThumbnailStatus,
        published_at: finalHistoryStatus === 'Published' ? nowIso : null,
        completed_at: nowIso,
        error_details: null,
      },
      projectStatus: freshJob.project_id ? 'Published' : undefined,
      dbPath,
    });

    // Clean up ephemeral direct-publish temp files once upload + thumbnail confirm completely
    if (freshJob.is_direct && freshJob.temp_session_id) {
      await cleanupDirectTempSession(freshJob.temp_session_id, storageRoot).catch(() => {});
    }

    return getPublishingJobById(jobId, dbPath);
  } finally {
    activeExecutionIds.delete(jobId);
  }
}

/**
 * Validates all publishing requirements, persists an idempotent job + history row,
 * and starts the resumable YouTube upload.
 */
export async function startOrResumePublishJob({
  input,
  idempotencyKey,
  sync = false,
  fetchImpl = fetch,
  rawEnv = process.env,
  dbPath,
  storageRoot,
} = {}) {
  const validation = validatePublishInput(input);
  if (!validation.valid) {
    throw new PublishingError('INVALID_PUBLISH_INPUT', validation.errors[0], 400);
  }
  const clean = validation.value;

  const db = getDatabase(dbPath);
  const project = db
    .prepare('SELECT id, title FROM projects WHERE id = ?')
    .get(clean.projectId);
  if (!project) {
    throw new PublishingError('PROJECT_NOT_FOUND', 'Selected video project was not found.', 404);
  }

  const video = db
    .prepare('SELECT * FROM videos WHERE project_id = ?')
    .get(clean.projectId);
  if (!video) {
    throw new PublishingError(
      'VIDEO_FILE_MISSING',
      'This project does not have an imported MP4 video file yet.',
      400
    );
  }

  // Verify local video file exists safely inside STORAGE_PATH
  let fileStat;
  try {
    fileStat = await statStoredFile(video.storage_path, storageRoot);
  } catch {
    throw new PublishingError(
      'LOCAL_FILE_MISSING',
      'The local video file is missing or cannot be read from studio storage.',
      400
    );
  }

  // Verify selected or active thumbnail belongs cleanly to this project
  let selectedAsset = null;
  if (clean.thumbnailAssetId) {
    selectedAsset = db
      .prepare('SELECT * FROM assets WHERE id = ? AND project_id = ?')
      .get(clean.thumbnailAssetId, clean.projectId);
    if (!selectedAsset) {
      throw new PublishingError(
        'THUMBNAIL_NOT_FOUND',
        'Selected thumbnail was not found for this video.',
        400
      );
    }
    try {
      resolveSafeStoragePath(selectedAsset.storage_path, storageRoot);
    } catch {
      throw new PublishingError(
        'INVALID_THUMBNAIL_PATH',
        'Selected thumbnail path could not be verified.',
        400
      );
    }
  }

  // Require connected YouTube channel WITH upload permission
  const ytConn = db
    .prepare(
      "SELECT * FROM youtube_connections WHERE status = 'connected' ORDER BY updated_at DESC LIMIT 1"
    )
    .get();

  if (!ytConn) {
    throw new PublishingError(
      'YOUTUBE_NOT_CONNECTED',
      'Connect your YouTube channel in Connections before publishing.',
      409,
      true
    );
  }

  const grantedScopes = parseJsonArray(ytConn.granted_scopes);
  if (!hasUploadPermission(grantedScopes)) {
    throw new PublishingError(
      'YOUTUBE_PERMISSION_UPGRADE_REQUIRED',
      'Your YouTube connection is currently read-only. Reconnect your channel to approve video publishing permission.',
      403,
      true
    );
  }

  // Duplicate prevention: check active jobs on this project or matching idempotency key
  const cleanIdempotency =
    idempotencyKey && String(idempotencyKey).trim()
      ? String(idempotencyKey).trim()
      : crypto.randomUUID();

  const existingByIdempotency = db
    .prepare('SELECT * FROM publishing_jobs WHERE idempotency_key = ?')
    .get(cleanIdempotency);

  if (existingByIdempotency) {
    if (
      existingByIdempotency.status === 'Failed' ||
      existingByIdempotency.status === 'Uploading'
    ) {
      return retryPublishingJob(existingByIdempotency.id, {
        sync,
        fetchImpl,
        rawEnv,
        dbPath,
        storageRoot,
      });
    }
    return getPublishingJobById(existingByIdempotency.id, dbPath);
  }

  const existingActive = db
    .prepare(
      `SELECT id, status FROM publishing_jobs
       WHERE project_id = ? AND status IN ('Ready', 'Uploading', 'Processing')
       LIMIT 1`
    )
    .get(clean.projectId);

  if (existingActive) {
    throw new PublishingError(
      'PUBLISH_ALREADY_IN_PROGRESS',
      'An upload for this video is already in progress. Check Publishing History to monitor or retry.',
      409,
      false
    );
  }

  const jobId = crypto.randomUUID();
  const historyId = crypto.randomUUID();

  withTransaction((tx) => {
    // Also persist chosen publishing details cleanly in video_metadata
    tx.prepare(
      `INSERT INTO video_metadata (
         id, project_id, selected_title, long_description, search_tags, hashtags,
         category_id, made_for_kids
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id) DO UPDATE SET
         selected_title = excluded.selected_title,
         long_description = excluded.long_description,
         search_tags = excluded.search_tags,
         hashtags = excluded.hashtags,
         category_id = excluded.category_id,
         made_for_kids = excluded.made_for_kids,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
    ).run(
      crypto.randomUUID(),
      clean.projectId,
      clean.title,
      clean.description,
      JSON.stringify(clean.tags),
      JSON.stringify(clean.hashtags),
      clean.categoryId,
      clean.madeForKids ? 1 : 0
    );

    tx.prepare(
      `INSERT INTO publishing_jobs (
         id, project_id, youtube_connection_id, idempotency_key, status,
         privacy_status, made_for_kids, scheduled_publish_at, scheduled_timezone,
         playlist_id, thumbnail_asset_id, publish_title, publish_description,
         publish_tags, publish_category_id, bytes_uploaded, total_bytes,
         thumbnail_status, attempt_count
       ) VALUES (?, ?, ?, ?, 'Uploading', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 1)`
    ).run(
      jobId,
      clean.projectId,
      ytConn.id,
      cleanIdempotency,
      clean.privacyStatus,
      clean.madeForKids ? 1 : 0,
      clean.scheduledPublishAt,
      clean.scheduledTimezone,
      clean.playlistId,
      selectedAsset ? selectedAsset.id : null,
      clean.title,
      clean.description,
      JSON.stringify(clean.tags),
      clean.categoryId,
      fileStat.size,
      selectedAsset ? 'pending' : 'skipped'
    );

    tx.prepare(
      `INSERT INTO publishing_history (
         id, project_id, video_id, publishing_job_id, video_title,
         source_filename, thumbnail_snapshot_path, privacy_status,
         upload_status, thumbnail_status, bytes_uploaded, total_bytes,
         scheduled_publish_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Uploading', ?, 0, ?, ?)`
    ).run(
      historyId,
      clean.projectId,
      video.id,
      jobId,
      clean.title,
      video.original_filename,
      selectedAsset ? selectedAsset.storage_path : null,
      clean.privacyStatus,
      selectedAsset ? 'pending' : 'skipped',
      fileStat.size,
      clean.scheduledPublishAt
    );

    tx.prepare(
      `UPDATE projects
       SET status = 'Uploading', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`
    ).run(clean.projectId);
  }, dbPath);

  if (sync) {
    return executePublishingJob(jobId, {
      fetchImpl,
      rawEnv,
      dbPath,
      storageRoot,
    });
  }

  // Launch background upload & processing pipeline without blocking HTTP response
  void executePublishingJob(jobId, {
    fetchImpl,
    rawEnv,
    dbPath,
    storageRoot,
  }).catch(() => {});

  return getPublishingJobById(jobId, dbPath);
}

/**
 * Retries a failed or incomplete publishing job cleanly without duplicating YouTube videos.
 */
export async function retryPublishingJob(
  jobId,
  {
    sync = false,
    fetchImpl = fetch,
    rawEnv = process.env,
    dbPath,
    storageRoot,
  } = {}
) {
  const db = getDatabase(dbPath);
  const job = db.prepare('SELECT * FROM publishing_jobs WHERE id = ?').get(jobId);
  if (!job) {
    throw new PublishingError('JOB_NOT_FOUND', 'Publishing record was not found.', 404);
  }

  if (job.status === 'Published' && job.thumbnail_status !== 'failed') {
    throw new PublishingError(
      'ALREADY_PUBLISHED',
      'This video has already completed publishing.',
      400
    );
  }

  const nextStatus = job.youtube_video_id ? 'Processing' : 'Uploading';
  const nextAttempt = Number(job.attempt_count || 0) + 1;

  withTransaction((tx) => {
    tx.prepare(
      `UPDATE publishing_jobs
       SET status = ?,
           attempt_count = ?,
           last_error_code = NULL,
           last_error_message = NULL,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`
    ).run(nextStatus, nextAttempt, jobId);

    tx.prepare(
      `UPDATE publishing_history
       SET upload_status = ?,
           error_details = NULL,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE publishing_job_id = ?`
    ).run(nextStatus, jobId);

    if (job.project_id) {
      tx.prepare(
        `UPDATE projects
         SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         WHERE id = ?`
      ).run(nextStatus, job.project_id);
    }
  }, dbPath);

  if (sync) {
    return executePublishingJob(jobId, {
      fetchImpl,
      rawEnv,
      dbPath,
      storageRoot,
    });
  }

  void executePublishingJob(jobId, {
    fetchImpl,
    rawEnv,
    dbPath,
    storageRoot,
  }).catch(() => {});

  return getPublishingJobById(jobId, dbPath);
}

/**
 * Starts an ephemeral direct-to-YouTube publish job using a temporary streamed video file.
 * Does NOT create any record in `projects`, `videos`, or permanent Video Library storage.
 * Cleans up temp files automatically once upload & thumbnail attachment succeed.
 */
export async function startDirectPublishJob({
  sessionId,
  input,
  idempotencyKey,
  sync = false,
  fetchImpl = fetch,
  rawEnv = process.env,
  dbPath,
  storageRoot,
} = {}) {
  const tempSession = await getDirectTempSession(sessionId, storageRoot);
  if (!tempSession) {
    throw new PublishingError(
      'TEMP_SESSION_NOT_FOUND',
      'Your selected video expired or was removed. Please choose the video again.',
      404
    );
  }

  const validation = validatePublishInput(input, { requireProjectId: false });
  if (!validation.valid) {
    throw new PublishingError('INVALID_PUBLISH_INPUT', validation.errors[0], 400);
  }
  const clean = validation.value;

  const db = getDatabase(dbPath);
  const ytConn = db
    .prepare(
      "SELECT * FROM youtube_connections WHERE status = 'connected' ORDER BY updated_at DESC LIMIT 1"
    )
    .get();

  if (!ytConn) {
    throw new PublishingError(
      'YOUTUBE_NOT_CONNECTED',
      'Connect your YouTube channel before publishing.',
      409,
      true
    );
  }

  const grantedScopes = parseJsonArray(ytConn.granted_scopes);
  if (!hasUploadPermission(grantedScopes)) {
    throw new PublishingError(
      'YOUTUBE_PERMISSION_UPGRADE_REQUIRED',
      'Approve video publishing permission on your YouTube connection before uploading.',
      403,
      true
    );
  }

  const cleanIdempotency =
    idempotencyKey && String(idempotencyKey).trim()
      ? String(idempotencyKey).trim()
      : crypto.randomUUID();

  const existingByIdempotency = db
    .prepare('SELECT * FROM publishing_jobs WHERE idempotency_key = ?')
    .get(cleanIdempotency);

  if (existingByIdempotency) {
    if (
      existingByIdempotency.status === 'Failed' ||
      existingByIdempotency.status === 'Uploading'
    ) {
      return retryPublishingJob(existingByIdempotency.id, {
        sync,
        fetchImpl,
        rawEnv,
        dbPath,
        storageRoot,
      });
    }
    return getPublishingJobById(existingByIdempotency.id, dbPath);
  }

  const fileStat = await statStoredFile(tempSession.storagePath, storageRoot);
  const jobId = crypto.randomUUID();
  const historyId = crypto.randomUUID();

  withTransaction((tx) => {
    tx.prepare(
      `INSERT INTO publishing_jobs (
         id, project_id, is_direct, temp_session_id, source_filename,
         source_mime_type, temp_storage_path, temp_thumbnail_path,
         temp_thumbnail_mime, youtube_connection_id, idempotency_key, status,
         privacy_status, made_for_kids, scheduled_publish_at, scheduled_timezone,
         playlist_id, thumbnail_asset_id, publish_title, publish_description,
         publish_tags, publish_category_id, bytes_uploaded, total_bytes,
         thumbnail_status, attempt_count
       ) VALUES (?, NULL, 1, ?, ?, ?, ?, ?, ?, ?, ?, 'Uploading', ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, 0, ?, ?, 1)`
    ).run(
      jobId,
      tempSession.sessionId,
      tempSession.originalFilename,
      tempSession.mimeType || 'video/mp4',
      tempSession.storagePath,
      tempSession.thumbnailPath || null,
      tempSession.thumbnailMimeType || null,
      ytConn.id,
      cleanIdempotency,
      clean.privacyStatus,
      clean.madeForKids ? 1 : 0,
      clean.scheduledPublishAt,
      clean.scheduledTimezone,
      clean.playlistId,
      clean.title,
      clean.description,
      JSON.stringify(clean.tags),
      clean.categoryId,
      fileStat.size,
      tempSession.thumbnailPath ? 'pending' : 'skipped'
    );

    tx.prepare(
      `INSERT INTO publishing_history (
         id, project_id, is_direct, video_id, publishing_job_id, video_title,
         source_filename, thumbnail_snapshot_path, privacy_status,
         upload_status, thumbnail_status, bytes_uploaded, total_bytes,
         scheduled_publish_at
       ) VALUES (?, NULL, 1, NULL, ?, ?, ?, ?, ?, 'Uploading', ?, 0, ?, ?)`
    ).run(
      historyId,
      jobId,
      clean.title,
      tempSession.originalFilename,
      tempSession.thumbnailPath || null,
      clean.privacyStatus,
      tempSession.thumbnailPath ? 'pending' : 'skipped',
      fileStat.size,
      clean.scheduledPublishAt
    );
  }, dbPath);

  if (sync) {
    return executePublishingJob(jobId, {
      fetchImpl,
      rawEnv,
      dbPath,
      storageRoot,
    });
  }

  void executePublishingJob(jobId, {
    fetchImpl,
    rawEnv,
    dbPath,
    storageRoot,
  }).catch(() => {});

  return getPublishingJobById(jobId, dbPath);
}

/**
 * Checks YouTube processing status for an in-progress Processing job and completes thumbnail/final state.
 */
export async function refreshPublishingJobStatus(
  jobId,
  {
    fetchImpl = fetch,
    rawEnv = process.env,
    dbPath,
    storageRoot,
  } = {}
) {
  const existing = getPublishingJobById(jobId, dbPath);
  if (!existing) {
    throw new PublishingError('JOB_NOT_FOUND', 'Publishing record was not found.', 404);
  }

  if (
    existing.status === 'Processing' &&
    existing.youtubeVideoId &&
    !activeExecutionIds.has(jobId)
  ) {
    return executePublishingJob(jobId, {
      fetchImpl,
      rawEnv,
      dbPath,
      storageRoot,
      maxProcessingChecks: 1,
    });
  }

  return existing;
}

/**
 * Saves publishing metadata as a local draft without starting an upload.
 */
export function savePublishingDraft(input = {}, dbPath) {
  const title = String(input.title || '').trim();
  const projectId = String(input.projectId || '').trim();
  if (!projectId) {
    throw new PublishingError('INVALID_PUBLISH_INPUT', 'Select a video project first.', 400);
  }
  if (!title) {
    throw new PublishingError('INVALID_PUBLISH_INPUT', 'Enter a video title to save your draft.', 400);
  }

  const db = getDatabase(dbPath);
  const project = db.prepare('SELECT id FROM projects WHERE id = ?').get(projectId);
  if (!project) {
    throw new PublishingError('PROJECT_NOT_FOUND', 'Selected video project was not found.', 404);
  }

  const validation = validatePublishInput({ ...input, publishMode: 'draft' });
  if (!validation.valid) {
    throw new PublishingError('INVALID_PUBLISH_INPUT', validation.errors[0], 400);
  }
  const clean = validation.value;

  withTransaction((tx) => {
    tx.prepare(
      `UPDATE projects
       SET title = ?, status = 'Ready', updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`
    ).run(clean.title, clean.projectId);

    tx.prepare(
      `INSERT INTO video_metadata (
         id, project_id, selected_title, long_description, search_tags, hashtags,
         category_id, made_for_kids
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(project_id) DO UPDATE SET
         selected_title = excluded.selected_title,
         long_description = excluded.long_description,
         search_tags = excluded.search_tags,
         hashtags = excluded.hashtags,
         category_id = excluded.category_id,
         made_for_kids = excluded.made_for_kids,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
    ).run(
      crypto.randomUUID(),
      clean.projectId,
      clean.title,
      clean.rawDescription || clean.description,
      JSON.stringify(clean.tags),
      JSON.stringify(clean.hashtags),
      clean.categoryId,
      clean.madeForKids ? 1 : 0
    );
  }, dbPath);

  return { saved: true, projectId: clean.projectId };
}
