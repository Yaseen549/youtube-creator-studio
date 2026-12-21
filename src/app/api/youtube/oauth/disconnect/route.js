import { NextResponse } from 'next/server';
import { checkRateLimit } from '@/services/security/rateLimit';
import { requireOwnerSession } from '@/services/security/session';
import {
  disconnectYouTubeConnection,
  OAUTH_STATE_COOKIE_NAME,
} from '@/services/youtube/oauthService';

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

  const rate = checkRateLimit(`youtube-oauth-disconnect:${getClientKey(request)}`, {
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
          message: 'Too many requests. Please wait a moment before trying again.',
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

  try {
    const result = await disconnectYouTubeConnection();
    const response = NextResponse.json(
      {
        ok: true,
        data: {
          disconnected: result.disconnected,
          revokedRemote: result.revokedRemote,
        },
        error: null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
    response.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    return response;
  } catch {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'YOUTUBE_DISCONNECT_FAILED',
          message: 'Could not disconnect your YouTube account cleanly. Please try again.',
        },
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
