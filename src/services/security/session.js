import { NextResponse } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/constants';

const DEFAULT_TTL_SECONDS = 60 * 60 * 24 * 7; // 7 days
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

// In-process JTI revocation map for immediate single-instance logout invalidation.
// Note: In multi-instance serverless deployments, cross-instance revocation requires
// persistent session storage (planned for future multi-user SaaS phase).
const revokedSessionJtis = new Map();

const CLOUD_DEPLOY_ENV_KEYS = [
  'VERCEL',
  'VERCEL_ENV',
  'VERCEL_URL',
  'RAILWAY_ENVIRONMENT',
  'FLY_APP_NAME',
  'RENDER',
  'AWS_LAMBDA_FUNCTION_NAME',
  'NETLIFY',
];

function isLoopbackBaseUrl(rawUrl) {
  if (!rawUrl || !rawUrl.trim()) return true;
  try {
    const parsed = new URL(rawUrl.trim());
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '[::1]'
    );
  } catch {
    return false;
  }
}

function toBase64Url(uint8Array) {
  let binary = '';
  for (let i = 0; i < uint8Array.length; i += 1) {
    binary += String.fromCharCode(uint8Array[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function fromBase64Url(value) {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function timingSafeEqualBytes(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

function pruneExpiredRevocations(nowSeconds) {
  for (const [jti, exp] of revokedSessionJtis.entries()) {
    if (exp <= nowSeconds) {
      revokedSessionJtis.delete(jti);
    }
  }
}

async function signPayload(payloadB64, secret) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(payloadB64));
  return toBase64Url(new Uint8Array(sig));
}

/**
 * Determines the current single-owner authentication mode from environment config.
 * Fails closed (`misconfigured_prod`) unless credentials are valid OR the process
 * is strictly confirmed to be running on a local development machine.
 */
export function getAuthBoundaryState(env = process.env) {
  const password = (env.OWNER_ACCESS_PASSWORD || '').trim();
  const secret = (env.OWNER_SESSION_SECRET || '').trim();

  if (password.length > 0 && secret.length >= 32) {
    return { mode: 'enforced', configured: true };
  }

  const isStrictDevelopment = env.NODE_ENV === 'development';
  const hasCloudMarker = CLOUD_DEPLOY_ENV_KEYS.some(
    (key) => typeof env[key] === 'string' && env[key].trim().length > 0
  );
  const isLoopback = isLoopbackBaseUrl(env.APP_BASE_URL);

  if (isStrictDevelopment && !hasCloudMarker && isLoopback) {
    return { mode: 'dev_open', configured: false };
  }

  return { mode: 'misconfigured_prod', configured: false };
}

/**
 * Validates that state-changing requests originate from the same host/origin (CSRF defense).
 */
export function verifySameOriginRequest(request) {
  if (!MUTATING_METHODS.has(request.method.toUpperCase())) {
    return { valid: true };
  }

  const host =
    request.headers.get('x-forwarded-host') ||
    request.headers.get('host') ||
    '';
  const origin = request.headers.get('origin');
  const referer = request.headers.get('referer');

  if (!host) {
    return { valid: false, reason: 'missing_host' };
  }

  if (origin) {
    try {
      const originHost = new URL(origin).host;
      return originHost === host
        ? { valid: true }
        : { valid: false, reason: 'origin_mismatch' };
    } catch {
      return { valid: false, reason: 'invalid_origin' };
    }
  }

  if (referer) {
    try {
      const refererHost = new URL(referer).host;
      return refererHost === host
        ? { valid: true }
        : { valid: false, reason: 'referer_mismatch' };
    } catch {
      return { valid: false, reason: 'invalid_referer' };
    }
  }

  // Reject browser cross-site form/fetch requests lacking Origin/Referer when Sec-Fetch-Site is cross-site
  const fetchSite = request.headers.get('sec-fetch-site');
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return { valid: false, reason: 'cross_site_fetch' };
  }

  return { valid: true };
}

/**
 * Constant-time comparison against OWNER_ACCESS_PASSWORD using SHA-256 digests.
 */
export async function verifyOwnerPassword(candidate, expectedPassword) {
  if (typeof candidate !== 'string' || typeof expectedPassword !== 'string') {
    return false;
  }
  if (!candidate || !expectedPassword) {
    return false;
  }
  const encoder = new TextEncoder();
  const [hashA, hashB] = await Promise.all([
    crypto.subtle.digest('SHA-256', encoder.encode(candidate)),
    crypto.subtle.digest('SHA-256', encoder.encode(expectedPassword)),
  ]);
  return timingSafeEqualBytes(new Uint8Array(hashA), new Uint8Array(hashB));
}

/**
 * Creates a signed HMAC-SHA256 session token with a unique JTI for the HttpOnly cookie.
 */
export async function createSessionToken(secret, ttlSeconds = DEFAULT_TTL_SECONDS) {
  if (!secret || secret.length < 32) {
    throw new Error('OWNER_SESSION_SECRET must be at least 32 characters.');
  }
  const now = Math.floor(Date.now() / 1000);
  const jtiBytes = new Uint8Array(16);
  crypto.getRandomValues(jtiBytes);
  const payload = JSON.stringify({
    sub: 'owner',
    jti: toBase64Url(jtiBytes),
    iat: now,
    exp: now + ttlSeconds,
  });
  const payloadB64 = toBase64Url(new TextEncoder().encode(payload));
  const signature = await signPayload(payloadB64, secret);
  return `${payloadB64}.${signature}`;
}

/**
 * Verifies an HMAC-SHA256 session token and checks in-process revocation.
 */
export async function verifySessionToken(token, secret) {
  if (!token || !secret || secret.length < 32 || typeof token !== 'string') {
    return { valid: false, reason: 'missing' };
  }

  const parts = token.split('.');
  if (parts.length !== 2) {
    return { valid: false, reason: 'malformed' };
  }

  const [payloadB64, signatureB64] = parts;
  const expectedSig = await signPayload(payloadB64, secret);
  const encoder = new TextEncoder();

  if (!timingSafeEqualBytes(encoder.encode(signatureB64), encoder.encode(expectedSig))) {
    return { valid: false, reason: 'signature' };
  }

  try {
    const decoded = JSON.parse(new TextDecoder().decode(fromBase64Url(payloadB64)));
    const now = Math.floor(Date.now() / 1000);
    pruneExpiredRevocations(now);

    if (decoded.sub !== 'owner' || typeof decoded.exp !== 'number' || decoded.exp <= now) {
      return { valid: false, reason: 'expired' };
    }
    if (decoded.jti && revokedSessionJtis.has(decoded.jti)) {
      return { valid: false, reason: 'revoked' };
    }
    return { valid: true, payload: decoded };
  } catch {
    return { valid: false, reason: 'invalid_payload' };
  }
}

/**
 * Revokes a verified session token's JTI in-process on logout.
 */
export async function revokeSessionToken(token, secret) {
  const verified = await verifySessionToken(token, secret);
  if (verified.valid && verified.payload?.jti) {
    revokedSessionJtis.set(verified.payload.jti, verified.payload.exp);
    return true;
  }
  return false;
}

/**
 * Direct server-side authorization guard for Route Handlers (defense-in-depth alongside middleware).
 * Returns `{ authorized: true }` or `{ authorized: false, response: NextResponse }`.
 */
export async function requireOwnerSession(request, env = process.env) {
  const csrf = verifySameOriginRequest(request);
  if (!csrf.valid) {
    return {
      authorized: false,
      response: NextResponse.json(
        {
          ok: false,
          data: null,
          error: {
            code: 'CSRF_REJECTED',
            message: 'Request origin could not be verified.',
          },
        },
        { status: 403 }
      ),
    };
  }

  const boundary = getAuthBoundaryState(env);

  if (boundary.mode === 'dev_open') {
    return { authorized: true, mode: 'dev_open' };
  }

  if (boundary.mode === 'misconfigured_prod') {
    return {
      authorized: false,
      response: NextResponse.json(
        {
          ok: false,
          data: null,
          error: {
            code: 'AUTH_NOT_CONFIGURED',
            message: 'Workspace access protection is not configured on the server.',
          },
        },
        { status: 503 }
      ),
    };
  }

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const verification = await verifySessionToken(token, env.OWNER_SESSION_SECRET);

  if (!verification.valid) {
    return {
      authorized: false,
      response: NextResponse.json(
        {
          ok: false,
          data: null,
          error: {
            code: 'UNAUTHORIZED',
            message: 'Please sign in to access Creator Studio.',
          },
        },
        { status: 401 }
      ),
    };
  }

  return { authorized: true, mode: 'enforced', payload: verification.payload };
}

export function getSessionCookieOptions(isProd) {
  return {
    name: SESSION_COOKIE_NAME,
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(isProd),
    path: '/',
    maxAge: DEFAULT_TTL_SECONDS,
  };
}
