import crypto from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/constants';
import { getDatabase } from '@/lib/db/database';
import { decryptSecret, encryptSecret } from '@/services/security/encryption';
import { checkRateLimit } from '@/services/security/rateLimit';
import { redactSensitiveText } from '@/services/security/redact';
import {
  createSessionToken,
  getAuthBoundaryState,
  requireOwnerSession,
  revokeSessionToken,
  verifyOwnerPassword,
  verifySameOriginRequest,
  verifySessionToken,
} from '@/services/security/session';

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
  delete globalThis.window;
});

describe('AES-256-GCM token encryption', () => {
  const testKey = crypto.randomBytes(32).toString('hex');

  it('encrypts and decrypts refresh tokens with a fresh random IV', () => {
    const sampleToken = '1//0gFakeTestTokenValue12345';
    const first = encryptSecret(sampleToken, testKey);
    const second = encryptSecret(sampleToken, testKey);

    expect(first.ciphertext).not.toBe(sampleToken);
    expect(first.iv).not.toBe(second.iv);
    expect(decryptSecret(first, testKey)).toBe(sampleToken);
    expect(decryptSecret(second, testKey)).toBe(sampleToken);
  });

  it('rejects tampered authentication tags', () => {
    const encrypted = encryptSecret('secret-token', testKey);
    const tampered = {
      ...encrypted,
      tag: Buffer.from(crypto.randomBytes(16)).toString('base64'),
    };
    expect(() => decryptSecret(tampered, testKey)).toThrow();
  });

  it('fails clearly when encryption key is missing or wrong length', () => {
    expect(() => encryptSecret('secret', '')).toThrow('TOKEN_ENCRYPTION_KEY');
    expect(() => encryptSecret('secret', 'short-key')).toThrow('32-byte');
  });
});

describe('Single-owner HMAC session, logout revocation & fail-closed auth boundary', () => {
  const secret = crypto.randomBytes(32).toString('hex');

  it('creates, verifies, and revokes signed session tokens on logout', async () => {
    const token = await createSessionToken(secret, 3600);
    const validResult = await verifySessionToken(token, secret);
    expect(validResult.valid).toBe(true);
    expect(validResult.payload.sub).toBe('owner');
    expect(typeof validResult.payload.jti).toBe('string');

    const revoked = await revokeSessionToken(token, secret);
    expect(revoked).toBe(true);

    const afterLogout = await verifySessionToken(token, secret);
    expect(afterLogout.valid).toBe(false);
    expect(afterLogout.reason).toBe('revoked');
  });

  it('rejects tampered or expired tokens', async () => {
    const token = await createSessionToken(secret, 3600);
    const [payload] = token.split('.');
    const badResult = await verifySessionToken(`${payload}.invalidsig`, secret);
    expect(badResult.valid).toBe(false);

    const expiredToken = await createSessionToken(secret, -10);
    const expiredResult = await verifySessionToken(expiredToken, secret);
    expect(expiredResult.valid).toBe(false);
    expect(expiredResult.reason).toBe('expired');
  });

  it('verifies owner password in constant time', async () => {
    expect(await verifyOwnerPassword('correct-pass', 'correct-pass')).toBe(true);
    expect(await verifyOwnerPassword('wrong-pass', 'correct-pass')).toBe(false);
    expect(await verifyOwnerPassword('', 'correct-pass')).toBe(false);
  });

  it('allows dev_open ONLY in strict local development', () => {
    expect(getAuthBoundaryState({ NODE_ENV: 'development' }).mode).toBe('dev_open');
    expect(
      getAuthBoundaryState({
        NODE_ENV: 'development',
        APP_BASE_URL: 'http://localhost:3000',
      }).mode
    ).toBe('dev_open');
  });

  it('prevents dev_open in production, unknown NODE_ENV, cloud platforms, or non-local URLs', () => {
    expect(getAuthBoundaryState({ NODE_ENV: 'production' }).mode).toBe('misconfigured_prod');
    expect(getAuthBoundaryState({}).mode).toBe('misconfigured_prod');
    expect(getAuthBoundaryState({ NODE_ENV: 'staging' }).mode).toBe('misconfigured_prod');
    expect(getAuthBoundaryState({ NODE_ENV: 'test' }).mode).toBe('misconfigured_prod');
    expect(
      getAuthBoundaryState({ NODE_ENV: 'development', VERCEL: '1' }).mode
    ).toBe('misconfigured_prod');
    expect(
      getAuthBoundaryState({
        NODE_ENV: 'development',
        APP_BASE_URL: 'https://creator-studio.example.com',
      }).mode
    ).toBe('misconfigured_prod');
    expect(
      getAuthBoundaryState({
        NODE_ENV: 'production',
        OWNER_ACCESS_PASSWORD: 'pass',
        OWNER_SESSION_SECRET: secret,
      }).mode
    ).toBe('enforced');
  });
});

describe('CSRF same-origin validation, route guard & rate limiting', () => {
  const secret = crypto.randomBytes(32).toString('hex');

  it('allows same-origin mutating requests and blocks cross-origin requests', () => {
    const sameOriginReq = new NextRequest('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        origin: 'http://localhost:3000',
      },
    });
    expect(verifySameOriginRequest(sameOriginReq).valid).toBe(true);

    const crossOriginReq = new NextRequest('http://localhost:3000/api/auth/login', {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        origin: 'https://evil.example',
      },
    });
    expect(verifySameOriginRequest(crossOriginReq).valid).toBe(false);

    const crossSiteFetchReq = new NextRequest('http://localhost:3000/api/auth/logout', {
      method: 'POST',
      headers: {
        host: 'localhost:3000',
        'sec-fetch-site': 'cross-site',
      },
    });
    expect(verifySameOriginRequest(crossSiteFetchReq).valid).toBe(false);
  });

  it('enforces owner session inside requireOwnerSession independently of middleware', async () => {
    const env = {
      NODE_ENV: 'production',
      OWNER_ACCESS_PASSWORD: 'secret-pass',
      OWNER_SESSION_SECRET: secret,
    };

    const unauthReq = new NextRequest('http://localhost:3000/api/integrations/status');
    const unauthResult = await requireOwnerSession(unauthReq, env);
    expect(unauthResult.authorized).toBe(false);
    expect(unauthResult.response.status).toBe(401);

    const token = await createSessionToken(secret, 3600);
    const authReq = new NextRequest('http://localhost:3000/api/integrations/status', {
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${token}`,
      },
    });
    const authResult = await requireOwnerSession(authReq, env);
    expect(authResult.authorized).toBe(true);

    const misconfiguredResult = await requireOwnerSession(unauthReq, {
      NODE_ENV: 'production',
    });
    expect(misconfiguredResult.authorized).toBe(false);
    expect(misconfiguredResult.response.status).toBe(503);
  });

  it('enforces sliding-window rate limits on authentication attempts', () => {
    const key = `test-limit-${Date.now()}`;
    expect(checkRateLimit(key, { limit: 2, windowMs: 60_000 }).allowed).toBe(true);
    expect(checkRateLimit(key, { limit: 2, windowMs: 60_000 }).allowed).toBe(true);
    const blocked = checkRateLimit(key, { limit: 2, windowMs: 60_000 });
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });
});

describe('SQLite server-only boundary & secret log redaction', () => {
  it('blocks SQLite getDatabase invocation if a browser window global exists', () => {
    globalThis.window = {};
    expect(() => getDatabase(':memory:')).toThrow('only be called on the server');
  });

  it('strips Bearer tokens, Google API keys, and query secrets from logs', () => {
    const raw = 'Error Bearer ya29.abc123 refresh_token=1//xyz AIzaSyDummyTestKey1234567890';
    const clean = redactSensitiveText(raw);
    expect(clean).not.toContain('ya29.abc123');
    expect(clean).not.toContain('1//xyz');
    expect(clean).not.toContain('AIzaSyDummyTestKey1234567890');
  });
});
