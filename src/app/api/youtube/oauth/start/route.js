import { NextResponse } from 'next/server';
import { requireOwnerSession } from '@/services/security/session';
import { checkRateLimit } from '@/services/security/rateLimit';
import {
  createYouTubeOAuthStart,
  getOAuthStateCookieOptions,
  OAUTH_STATE_COOKIE_NAME,
  YouTubeOAuthNotConfiguredError,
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

  const rate = checkRateLimit(`youtube-oauth-start:${getClientKey(request)}`, {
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
          message: 'Too many connection attempts. Please wait a few minutes and try again.',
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
    const { authUrl, stateCookieValue } = createYouTubeOAuthStart();
    const response = NextResponse.json(
      {
        ok: true,
        data: { authUrl },
        error: null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );

    response.cookies.set(
      OAUTH_STATE_COOKIE_NAME,
      stateCookieValue,
      getOAuthStateCookieOptions(process.env.NODE_ENV === 'production')
    );

    return response;
  } catch (error) {
    if (error instanceof YouTubeOAuthNotConfiguredError) {
      return NextResponse.json(
        {
          ok: false,
          data: null,
          error: {
            code: error.code,
            message:
              'YouTube connection is not set up yet. Open the setup guide to finish configuring your connection.',
          },
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'YOUTUBE_OAUTH_START_FAILED',
          message: 'Could not start YouTube connection right now. Please try again.',
        },
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
