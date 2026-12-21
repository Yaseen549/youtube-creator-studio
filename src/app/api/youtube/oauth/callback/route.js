import { NextResponse } from 'next/server';
import { getServerEnv } from '@/lib/env';
import { checkRateLimit } from '@/services/security/rateLimit';
import { requireOwnerSession } from '@/services/security/session';
import {
  completeYouTubeOAuthCallback,
  OAUTH_STATE_COOKIE_NAME,
  YouTubeOAuthError,
  YouTubeOAuthNotConfiguredError,
} from '@/services/youtube/oauthService';

const SAFE_REASON_CODES = {
  OAUTH_CANCELLED: 'cancelled',
  INVALID_OAUTH_STATE: 'state_invalid',
  MISSING_AUTH_CODE: 'missing_code',
  NO_CHANNEL_FOUND: 'no_channel',
  TOKEN_EXCHANGE_FAILED: 'token_exchange_failed',
  NO_REFRESH_TOKEN: 'missing_refresh_token',
  QUOTA_EXCEEDED: 'quota_exceeded',
  YOUTUBE_OAUTH_NOT_CONFIGURED: 'not_configured',
};

function getClientKey(request) {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0].trim();
  }
  return request.headers.get('x-real-ip') || 'local';
}

function buildIntegrationsRedirectUrl(request, queryParams) {
  const env = getServerEnv();
  const base = env.APP_BASE_URL || request.nextUrl.origin;
  const target = new URL('/integrations', base);
  for (const [key, value] of Object.entries(queryParams)) {
    if (value) {
      target.searchParams.set(key, value);
    }
  }
  return target;
}

export async function GET(request) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) {
    return auth.response;
  }

  const rate = checkRateLimit(`youtube-oauth-callback:${getClientKey(request)}`, {
    limit: 30,
    windowMs: 15 * 60 * 1000,
  });
  if (!rate.allowed) {
    const redirectUrl = buildIntegrationsRedirectUrl(request, {
      youtube: 'error',
      reason: 'rate_limited',
    });
    const res = NextResponse.redirect(redirectUrl);
    res.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }

  const { searchParams } = request.nextUrl;
  const code = searchParams.get('code');
  const state = searchParams.get('state');
  const oauthError = searchParams.get('error');
  const stateCookieValue = request.cookies.get(OAUTH_STATE_COOKIE_NAME)?.value;

  try {
    await completeYouTubeOAuthCallback({
      code,
      state,
      oauthError,
      stateCookieValue,
    });

    const redirectUrl = buildIntegrationsRedirectUrl(request, {
      youtube: 'connected',
    });
    const response = NextResponse.redirect(redirectUrl);
    response.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  } catch (error) {
    let reason = 'connection_failed';
    if (error instanceof YouTubeOAuthNotConfiguredError) {
      reason = 'not_configured';
    } else if (error instanceof YouTubeOAuthError) {
      reason = SAFE_REASON_CODES[error.code] || 'connection_failed';
    }

    const redirectUrl = buildIntegrationsRedirectUrl(request, {
      youtube: 'error',
      reason,
    });
    const response = NextResponse.redirect(redirectUrl);
    response.cookies.delete(OAUTH_STATE_COOKIE_NAME);
    response.headers.set('Cache-Control', 'no-store');
    return response;
  }
}
