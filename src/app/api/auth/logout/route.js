import { NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/constants';
import { getServerEnv } from '@/lib/env';
import {
  revokeSessionToken,
  verifySameOriginRequest,
} from '@/services/security/session';

export async function POST(request) {
  const csrf = verifySameOriginRequest(request);
  if (!csrf.valid) {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'CSRF_REJECTED',
          message: 'Request origin could not be verified.',
        },
      },
      { status: 403 }
    );
  }

  const env = getServerEnv();
  const currentToken = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  if (currentToken && env.OWNER_SESSION_SECRET) {
    await revokeSessionToken(currentToken, env.OWNER_SESSION_SECRET);
  }

  const response = NextResponse.json(
    {
      ok: true,
      data: { authenticated: false },
      error: null,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );

  response.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
    expires: new Date(0),
  });

  return response;
}
