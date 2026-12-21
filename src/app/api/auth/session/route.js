import { NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/constants';
import { getServerEnv } from '@/lib/env';
import { getAuthBoundaryState, verifySessionToken } from '@/services/security/session';

export async function GET(request) {
  const env = getServerEnv();
  const boundary = getAuthBoundaryState(env);

  if (boundary.mode === 'dev_open') {
    return NextResponse.json(
      {
        ok: true,
        data: { authenticated: true, mode: 'dev_open' },
        error: null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (boundary.mode === 'misconfigured_prod') {
    return NextResponse.json(
      {
        ok: false,
        data: { authenticated: false, mode: 'misconfigured_prod' },
        error: {
          code: 'AUTH_NOT_CONFIGURED',
          message: 'Workspace access protection is not configured on the server.',
        },
      },
      { status: 503, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const verified = await verifySessionToken(token, env.OWNER_SESSION_SECRET);

  return NextResponse.json(
    {
      ok: true,
      data: {
        authenticated: verified.valid,
        mode: 'enforced',
      },
      error: null,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
