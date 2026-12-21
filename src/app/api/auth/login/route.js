import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getServerEnv } from '@/lib/env';
import { checkRateLimit } from '@/services/security/rateLimit';
import {
  createSessionToken,
  getAuthBoundaryState,
  getSessionCookieOptions,
  verifyOwnerPassword,
  verifySameOriginRequest,
} from '@/services/security/session';

const loginSchema = z.object({
  password: z.string().min(1, 'Please enter your workspace passcode.'),
});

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
  const boundary = getAuthBoundaryState(env);

  if (!boundary.configured) {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'AUTH_NOT_CONFIGURED',
          message:
            boundary.mode === 'misconfigured_prod'
              ? 'Workspace access protection is not configured on the server.'
              : 'No workspace passcode has been set yet for local development.',
        },
      },
      { status: 503 }
    );
  }

  const clientIp =
    request.headers.get('x-real-ip')?.trim() ||
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    'local';

  const ipRate = checkRateLimit(`login:ip:${clientIp}`, {
    limit: 10,
    windowMs: 15 * 60 * 1000,
  });
  const globalRate = checkRateLimit('login:global', {
    limit: 30,
    windowMs: 15 * 60 * 1000,
  });

  if (!ipRate.allowed || !globalRate.allowed) {
    const waitSeconds = Math.max(ipRate.retryAfterSeconds, globalRate.retryAfterSeconds);
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'RATE_LIMITED',
          message: `Too many attempts. Please wait ${waitSeconds} seconds before trying again.`,
        },
      },
      { status: 429 }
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
        error: { code: 'INVALID_BODY', message: 'Invalid sign-in request.' },
      },
      { status: 400 }
    );
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message || 'Please enter your passcode.',
        },
      },
      { status: 400 }
    );
  }

  const isMatch = await verifyOwnerPassword(
    parsed.data.password,
    env.OWNER_ACCESS_PASSWORD
  );

  if (!isMatch) {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'That passcode did not match. Please try again.',
        },
      },
      { status: 401 }
    );
  }

  const token = await createSessionToken(env.OWNER_SESSION_SECRET);
  const response = NextResponse.json(
    {
      ok: true,
      data: { authenticated: true },
      error: null,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );

  const cookieOptions = getSessionCookieOptions(env.NODE_ENV === 'production');
  response.cookies.set(cookieOptions.name, token, cookieOptions);

  return response;
}
