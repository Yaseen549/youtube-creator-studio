import { NextResponse } from 'next/server';
import { getIntegrationReadiness, getServerEnv } from '@/lib/env';
import {
  MultipartParseError,
  parseStreamingMultipart,
} from '@/lib/http/streamMultipart';
import { getAiProvider } from '@/services/ai/provider';
import {
  AiNotConfiguredError,
  AiProviderError,
  AiResponseValidationError,
} from '@/services/ai/geminiProvider';
import { checkRateLimit } from '@/services/security/rateLimit';
import { logSafeDiagnostic } from '@/services/security/redact';
import { requireOwnerSession } from '@/services/security/session';
import {
  cleanupDirectTempSession,
  DirectTempStorageError,
  getDirectTempSession,
  storeDirectTempVideo,
} from '@/services/storage/directTempStorage';

function getClientKey(request) {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) return forwarded.split(',')[0].trim();
  return request.headers.get('x-real-ip') || 'local';
}

export async function POST(request) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) return auth.response;

  const rate = checkRateLimit(`direct-ai-analyze:${getClientKey(request)}`, {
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
          message: 'Too many AI analysis requests. Please wait a few minutes and try again.',
        },
      },
      { status: 429, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const contentType = request.headers.get('content-type') || '';
  if (!contentType.includes('multipart/form-data')) {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'INVALID_CONTENT_TYPE',
          message: 'Please select a video file before generating details.',
        },
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const env = getServerEnv();
  const readiness = getIntegrationReadiness();
  let tempSession = null;
  let stage = 'multipart_stream';

  try {
    const { fields, streamedResults } = await parseStreamingMultipart(request, {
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

    const existingSessionId = String(fields.sessionId || '').trim();
    const previousSessionId = String(fields.previousSessionId || '').trim();

    if (streamedResults.video) {
      tempSession = streamedResults.video;
      if (previousSessionId && previousSessionId !== tempSession.sessionId) {
        await cleanupDirectTempSession(previousSessionId).catch(() => {});
      }
    } else if (existingSessionId) {
      stage = 'temp_session_lookup';
      tempSession = await getDirectTempSession(existingSessionId);
      if (!tempSession) {
        return NextResponse.json(
          {
            ok: false,
            data: null,
            error: {
              code: 'TEMP_SESSION_NOT_FOUND',
              message: 'Your temporary video session expired. Please choose the video again.',
            },
          },
          { status: 404, headers: { 'Cache-Control': 'no-store' } }
        );
      }
    } else {
      return NextResponse.json(
        {
          ok: false,
          data: null,
          error: {
            code: 'MISSING_VIDEO',
            message: 'Choose a video from your computer first.',
          },
        },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const durationRaw = fields.durationSeconds;
    const widthRaw = fields.width;
    const heightRaw = fields.height;
    const durationSeconds = durationRaw ? Number(durationRaw) : null;
    const width = widthRaw ? Number(widthRaw) : null;
    const height = heightRaw ? Number(heightRaw) : null;
    const aspectRatio = String(fields.aspectRatio || '').trim() || null;
    const videoFormat = String(fields.videoFormat || 'shorts').trim();
    const userNote = String(fields.userNote || '').trim();

    stage = 'gemini_analysis';
    const aiProvider = getAiProvider();
    const metadata = await aiProvider.analyseVideoFileAndGenerateMetadata({
      filePath: tempSession.fullPath,
      mimeType: tempSession.mimeType,
      displayName: tempSession.originalFilename,
      durationSeconds: Number.isFinite(durationSeconds) ? durationSeconds : null,
      width: Number.isFinite(width) ? width : null,
      height: Number.isFinite(height) ? height : null,
      aspectRatio,
      videoFormat,
      userNote,
    });

    return NextResponse.json(
      {
        ok: true,
        data: {
          sessionId: tempSession.sessionId,
          video: {
            filename: tempSession.originalFilename,
            mimeType: tempSession.mimeType,
            fileSizeBytes: tempSession.fileSizeBytes,
          },
          metadata,
          imageProviderConfigured: readiness.image.configured,
        },
        error: null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    const preservedSessionId = tempSession?.sessionId || null;

    if (error instanceof MultipartParseError) {
      logSafeDiagnostic({
        route: '/api/publish/direct/analyze',
        stage,
        category: error.code,
        status: error.status,
        error,
      });
      return NextResponse.json(
        {
          ok: false,
          data: preservedSessionId ? { sessionId: preservedSessionId } : null,
          error: { code: error.code, message: error.message },
        },
        { status: error.status || 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (error instanceof DirectTempStorageError) {
      logSafeDiagnostic({
        route: '/api/publish/direct/analyze',
        stage,
        category: error.code,
        status: error.status,
        error,
      });
      return NextResponse.json(
        {
          ok: false,
          data: preservedSessionId ? { sessionId: preservedSessionId } : null,
          error: { code: error.code, message: error.message },
        },
        { status: error.status || 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (error instanceof AiNotConfiguredError) {
      logSafeDiagnostic({
        route: '/api/publish/direct/analyze',
        stage,
        category: error.code,
        status: 503,
        error,
      });
      return NextResponse.json(
        {
          ok: false,
          data: preservedSessionId ? { sessionId: preservedSessionId } : null,
          error: { code: error.code, message: error.message },
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (error instanceof AiResponseValidationError) {
      logSafeDiagnostic({
        route: '/api/publish/direct/analyze',
        stage,
        category: error.code,
        status: 502,
        error,
      });
      return NextResponse.json(
        {
          ok: false,
          data: preservedSessionId ? { sessionId: preservedSessionId } : null,
          error: { code: error.code, message: error.message },
        },
        { status: 502, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (error instanceof AiProviderError) {
      logSafeDiagnostic({
        route: '/api/publish/direct/analyze',
        stage,
        category: error.code,
        status: error.status || 502,
        error,
      });
      return NextResponse.json(
        {
          ok: false,
          data: preservedSessionId ? { sessionId: preservedSessionId } : null,
          error: { code: error.code, message: error.message },
        },
        { status: error.status || 502, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const isStorageFsError =
      error?.code === 'EACCES' ||
      error?.code === 'ENOENT' ||
      error?.code === 'ENOSPC' ||
      stage === 'temp_storage';

    logSafeDiagnostic({
      route: '/api/publish/direct/analyze',
      stage,
      category: isStorageFsError ? 'TEMP_STORAGE_ERROR' : 'UNEXPECTED_ERROR',
      status: 500,
      error,
    });

    return NextResponse.json(
      {
        ok: false,
        data: preservedSessionId ? { sessionId: preservedSessionId } : null,
        error: {
          code: isStorageFsError ? 'TEMP_STORAGE_ERROR' : 'DIRECT_AI_ANALYSIS_FAILED',
          message: isStorageFsError
            ? 'Temporary storage error while reading your video. Please try again.'
            : 'Something went wrong while analysing your video. Please try again.',
        },
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
