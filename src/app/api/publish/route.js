import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/services/security/rateLimit';
import { requireOwnerSession } from '@/services/security/session';
import {
  PublishingError,
  savePublishingDraft,
  startOrResumePublishJob,
} from '@/services/youtube/publishingService';

function getClientKey(request) {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return request.headers.get('x-real-ip') || 'local';
}

export async function POST(request) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) {
    return auth.response;
  }

  const rate = checkRateLimit(`youtube-publish-start:${getClientKey(request)}`, {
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
          message: 'Too many publishing requests. Please wait a few minutes and try again.',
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

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'INVALID_JSON',
          message: 'Could not read publishing details.',
        },
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  try {
    if (body?.publishMode === 'draft') {
      const draftResult = savePublishingDraft(body);
      return NextResponse.json(
        { ok: true, data: draftResult, error: null },
        { status: 200, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const job = await startOrResumePublishJob({
      input: body,
      idempotencyKey: body?.idempotencyKey,
      sync: Boolean(body?.sync),
    });

    return NextResponse.json(
      { ok: true, data: { job }, error: null },
      { status: body?.sync ? 200 : 202, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    if (error instanceof PublishingError) {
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

    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'PUBLISH_START_FAILED',
          message: 'Could not start YouTube publishing right now. Please try again.',
        },
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
