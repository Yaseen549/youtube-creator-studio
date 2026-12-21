import { NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/constants';
import {
  getAuthBoundaryState,
  verifySameOriginRequest,
  verifySessionToken,
} from '@/services/security/session';

const PUBLIC_PATHS = [
  '/login',
  '/api/health',
  '/api/auth/login',
  '/api/auth/logout',
  '/api/auth/session',
  '/api/youtube/oauth/callback',
];

function isPublicPath(pathname) {
  return PUBLIC_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

export async function middleware(request) {
  const { pathname } = request.nextUrl;

  if (pathname.startsWith('/_next') || pathname === '/favicon.ico') {
    return NextResponse.next();
  }

  // Enforce same-origin CSRF protection on all mutating API calls (including login/logout)
  if (pathname.startsWith('/api/')) {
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
  }

  if (isPublicPath(pathname)) {
    const res = NextResponse.next();
    if (pathname.startsWith('/api/')) {
      res.headers.set('Cache-Control', 'no-store');
    }
    return res;
  }

  const boundary = getAuthBoundaryState(process.env);

  if (boundary.mode === 'dev_open') {
    const res = NextResponse.next();
    if (pathname.startsWith('/api/')) {
      res.headers.set('Cache-Control', 'no-store');
    }
    return res;
  }

  if (boundary.mode === 'misconfigured_prod') {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        {
          ok: false,
          data: null,
          error: {
            code: 'AUTH_NOT_CONFIGURED',
            message: 'Workspace access protection is not configured on the server.',
          },
        },
        { status: 503 }
      );
    }
    return NextResponse.redirect(new URL('/login', request.url));
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const verification = await verifySessionToken(token, process.env.OWNER_SESSION_SECRET);

  if (verification.valid) {
    const res = NextResponse.next();
    if (pathname.startsWith('/api/')) {
      res.headers.set('Cache-Control', 'no-store');
    }
    return res;
  }

  if (pathname.startsWith('/api/')) {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'UNAUTHORIZED',
          message: 'Please sign in to access Creator Studio.',
        },
      },
      { status: 401 }
    );
  }

  const loginUrl = new URL('/login', request.url);
  loginUrl.searchParams.set('next', pathname);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
