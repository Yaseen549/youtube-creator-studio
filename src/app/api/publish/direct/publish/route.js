import { NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/env';
import {
  MultipartParseError,
  parseStreamingMultipart,
} from '@/lib/http/streamMultipart';
import { checkRateLimit } from '@/services/security/rateLimit';
import { logSafeDiagnostic } from '@/services/security/redact';
import { requireOwnerSession } from '@/services/security/session';
import {
  cleanupDirectTempSession,
  DirectTempStorageError,
  getDirectTempSession,
  storeDirectTempThumbnail,
  storeDirectTempVideo,
} from '@/services/storage/directTempStorage';
import {
  PublishingError,
  startDirectPublishJob,
} from '@/services/youtube/publishingService';

function getClientKey(request) {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.headers.get('x-real-ip') || 'local';
}

export async function POST(request) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) return auth.response;

  const rate = checkRateLimit(`direct-publish:${getClientKey(request)}`, {
    limit: 20,
    windowMs: 15 * 60 * 1000,
  });
  if (!rate.allowed) {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many publishing attempts. Please wait a few minutes and try again.',
        },
      },
      {
        status: 429,
        headers: {
          'Retry-After': String(rate.retryAfterSeconds),
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  const contentType = request.headers.get('content-type') || '';
  const env = getServerEnv();
  let createdFreshSession = false;
  let sessionId = null;
  let payload = {};
  let sync = false;
  let idempotencyKey = null;
  let stage = 'request_parse';

  try {
    if (contentType.includes('multipart/form-data')) {
      stage = 'multipart_stream';
      const { fields, files, streamedResults } = await parseStreamingMultipart(request, {
        streamFileFields: ['video'],
        onFilePart: async ({ filename, mimeType, stream }) => {
          stage = 'temp_storage';
          return storeDirectTempVideo({
            stream,
            originalFilename: filename || 'video.mp4',
            mimeType: mimeType || '',
            maxVideoSizeMb: env.MAX_VIDEO_SIZE_MB,
          });
        },
      });

      sessionId = String(fields.sessionId || '').trim() || null;
      const metadataRaw = String(fields.metadata || '{}');

      try {
        payload = JSON.parse(metadataRaw);
      } catch {
        return NextResponse.json(
          {
            ok: false,
            data: null,
            error: {
              code: 'INVALID_METADATA',
              message: 'Could not read publishing details.',
            },
          },
          { status: 400, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      sync = fields.sync === 'true' || Boolean(payload.sync);
      idempotencyKey =
        payload.idempotencyKey || String(fields.idempotencyKey || '').trim() || null;

      if (streamedResults.video) {
        if (sessionId && sessionId !== streamedResults.video.sessionId) {
          await cleanupDirectTempSession(sessionId).catch(() => {});
        }
        sessionId = streamedResults.video.sessionId;
        createdFreshSession = true;
      } else if (sessionId) {
        stage = 'temp_session_lookup';
        const existing = await getDirectTempSession(sessionId);
        if (!existing) {
          return NextResponse.json(
            {
              ok: false,
              data: null,
              error: {
                code: 'TEMP_SESSION_NOT_FOUND',
                message: 'Your selected video expired. Please choose it again.',
              },
            },
            { status: 404, headers: { 'Cache-Control': 'no-store' } }
          );
        }
      }

      if (!sessionId) {
        return NextResponse.json(
          {
            ok: false,
            data: null,
            error: {
              code: 'MISSING_VIDEO',
              message: 'Choose a video file before publishing.',
            },
          },
          { status: 400, headers: { 'Cache-Control': 'no-store' } }
        );
      }

      const thumbnailFile = files.thumbnail;
      if (thumbnailFile && thumbnailFile.size > 0) {
        stage = 'temp_thumbnail_storage';
        await storeDirectTempThumbnail({
          sessionId,
          buffer: thumbnailFile.buffer,
        });
      }
    } else {
      const body = await request.json();
      sessionId = String(body?.sessionId || '').trim() || null;
      payload = body || {};
      sync = Boolean(body?.sync);
      idempotencyKey = body?.idempotencyKey || null;
    }

    if (!sessionId) {
      return NextResponse.json(
        {
          ok: false,
          data: null,
          error: {
            code: 'MISSING_VIDEO',
            message: 'Choose a video file before publishing.',
          },
        },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    stage = 'youtube_publish_start';
    const job = await startDirectPublishJob({
      sessionId,
      input: payload,
      idempotencyKey,
      sync,
    });

    return NextResponse.json(
      { ok: true, data: { job, sessionId }, error: null },
      { status: sync ? 200 : 202, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    if (createdFreshSession && sessionId) {
      await cleanupDirectTempSession(sessionId).catch(() => {});
    }

    if (error instanceof MultipartParseError || error instanceof DirectTempStorageError) {
      logSafeDiagnostic({
        route: '/api/publish/direct/publish',
        stage,
        category: error.code,
        status: error.status,
        error,
      });
      return NextResponse.json(
        {
          ok: false,
          data: null,
          error: { code: error.code, message: error.message },
        },
        { status: error.status || 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (error instanceof PublishingError) {
      logSafeDiagnostic({
        route: '/api/publish/direct/publish',
        stage,
        category: error.code,
        status: error.status,
        error,
      });
      return NextResponse.json(
        {
          ok: false,
          data: null,
          error: {
            code: error.code,
            message: error.message,
            recoverable: error.recoverable,
          },
        },
        { status: error.status || 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    logSafeDiagnostic({
      route: '/api/publish/direct/publish',
      stage,
      category: 'UNEXPECTED_ERROR',
      status: 500,
      error,
    });

    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'DIRECT_PUBLISH_FAILED',
          message: 'Could not start publishing right now. Please try again.',
        },
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
