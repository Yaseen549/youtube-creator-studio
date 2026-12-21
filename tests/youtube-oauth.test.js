import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/constants';
import { closeDatabase, getDatabase } from '@/lib/db/database';
import { getServerEnv } from '@/lib/env';
import {
  DEFAULT_LOCAL_CALLBACK_URI,
  ENV_LOCAL_TEMPLATE,
  GOOGLE_CLOUD_SETUP_STEPS,
  KEY_GENERATION_COMMAND,
  OAUTH_SCOPES_BY_PHASE,
} from '@/lib/docs/googleCloudGuide';
import { decryptSecret } from '@/services/security/encryption';
import { createSessionToken } from '@/services/security/session';
import {
  completeYouTubeOAuthCallback,
  createYouTubeOAuthStart,
  disconnectYouTubeConnection,
  OAUTH_STATE_COOKIE_NAME,
  refreshYouTubeAccessToken,
  verifyStateCookiePayload,
  YOUTUBE_PHASE5_SCOPES,
  YOUTUBE_PUBLISHING_SCOPES,
  YOUTUBE_UPLOAD_SCOPE,
  hasUploadPermission,
  YouTubeOAuthError,
  YouTubeOAuthNotConfiguredError,
  YouTubeTokenExpiredError,
} from '@/services/youtube/oauthService';
import {
  getYouTubeConnectionStatus,
  listConnectedChannelPlaylists,
  listYouTubeCategories,
} from '@/services/youtube/channelService';
import { POST as oauthStartRoute } from '@/app/api/youtube/oauth/start/route';
import { GET as oauthCallbackRoute } from '@/app/api/youtube/oauth/callback/route';
import { POST as oauthDisconnectRoute } from '@/app/api/youtube/oauth/disconnect/route';
import { GET as youtubeStatusRoute } from '@/app/api/youtube/status/route';
import { GET as youtubePlaylistsRoute } from '@/app/api/youtube/playlists/route';
import { GET as youtubeCategoriesRoute } from '@/app/api/youtube/categories/route';

const ORIGINAL_ENV = { ...process.env };

function createMockFetch(handler) {
  return async (url, init) => handler(String(url), init || {});
}

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('Phase 5 YouTube OAuth, channel connection & setup guide sync', () => {
  const sessionSecret = crypto.randomBytes(32).toString('hex');
  const encryptionKey = crypto.randomBytes(32).toString('hex');
  let tempDir;

  beforeEach(async () => {
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cs-yt-oauth-'));
    process.env.DATABASE_PATH = path.join(tempDir, 'data', 'studio.db');
    process.env.STORAGE_PATH = path.join(tempDir, 'storage');
    process.env.NODE_ENV = 'test';
    process.env.APP_BASE_URL = 'http://localhost:3000';
    process.env.OWNER_ACCESS_PASSWORD = 'owner-pass-for-tests';
    process.env.OWNER_SESSION_SECRET = sessionSecret;
    process.env.TOKEN_ENCRYPTION_KEY = encryptionKey;
    process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
    process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret-value';
    process.env.GOOGLE_OAUTH_REDIRECT_URI =
      'http://localhost:3000/api/youtube/oauth/callback';
    process.env.YOUTUBE_API_KEY = '';
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    closeDatabase(process.env.DATABASE_PATH);
    process.env = { ...ORIGINAL_ENV };
    await fsp.rm(tempDir, { recursive: true, force: true });
  });

  it('generates OAuth start URL with youtube.readonly + youtube.upload and validates HMAC state cookie', () => {
    const { authUrl, stateCookieValue } = createYouTubeOAuthStart();
    const parsedUrl = new URL(authUrl);

    expect(parsedUrl.origin).toBe('https://accounts.google.com');
    expect(parsedUrl.searchParams.get('client_id')).toBe(
      'test-client-id.apps.googleusercontent.com'
    );
    expect(parsedUrl.searchParams.get('redirect_uri')).toBe(
      'http://localhost:3000/api/youtube/oauth/callback'
    );
    expect(parsedUrl.searchParams.get('scope')).toBe(
      'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.upload'
    );
    expect(YOUTUBE_PHASE5_SCOPES).toEqual([
      'https://www.googleapis.com/auth/youtube.readonly',
    ]);
    expect(YOUTUBE_PUBLISHING_SCOPES).toContain(YOUTUBE_UPLOAD_SCOPE);
    expect(hasUploadPermission(YOUTUBE_PUBLISHING_SCOPES)).toBe(true);
    expect(hasUploadPermission(YOUTUBE_PHASE5_SCOPES)).toBe(false);
    expect(parsedUrl.searchParams.get('include_granted_scopes')).toBe('true');
    expect(parsedUrl.searchParams.get('access_type')).toBe('offline');
    expect(parsedUrl.searchParams.get('code_challenge_method')).toBe('S256');

    const verified = verifyStateCookiePayload(stateCookieValue);
    expect(verified.valid).toBe(true);
    expect(verified.payload.state).toBe(parsedUrl.searchParams.get('state'));

    // Reject tampered and missing state cookies
    expect(verifyStateCookiePayload('').valid).toBe(false);
    expect(verifyStateCookiePayload(`${stateCookieValue}x`).valid).toBe(false);
  });

  it('completes callback, encrypts refresh token with AES-256-GCM, and never exposes tokens in status', async () => {
    const { authUrl, stateCookieValue } = createYouTubeOAuthStart();
    const state = new URL(authUrl).searchParams.get('state');
    const rawRefreshToken = '1//mock-google-refresh-token-secret-999';

    const mockFetch = createMockFetch(async (url, init) => {
      if (url.startsWith('https://oauth2.googleapis.com/token')) {
        expect(init.method).toBe('POST');
        return jsonResponse({
          access_token: 'mock-access-token-1',
          refresh_token: rawRefreshToken,
          scope: 'https://www.googleapis.com/auth/youtube.readonly',
        });
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/channels')) {
        expect(init.headers?.Authorization).toBe('Bearer mock-access-token-1');
        return jsonResponse({
          items: [
            {
              id: 'UC_MOCK_CHANNEL_01',
              snippet: {
                title: 'Sample Science Studio',
                customUrl: '@samplescience',
                description: 'Animated explainers on coding and space.',
                thumbnails: {
                  high: { url: 'https://yt3.ggpht.com/mock-avatar.jpg' },
                },
              },
              statistics: {
                subscriberCount: '12400',
                videoCount: '48',
                hiddenSubscriberCount: false,
              },
            },
          ],
        });
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const result = await completeYouTubeOAuthCallback({
      code: 'mock-auth-code-123',
      state,
      stateCookieValue,
      fetchImpl: mockFetch,
    });

    expect(result.channel.channelId).toBe('UC_MOCK_CHANNEL_01');
    expect(result.channel.channelTitle).toBe('Sample Science Studio');
    expect(result.channel.subscriberCount).toBe(12400);
    expect(result.channel.videoCount).toBe(48);

    // Inspect SQLite row directly: refresh token must be encrypted, never plaintext
    const db = getDatabase(process.env.DATABASE_PATH);
    const dbRow = db
      .prepare('SELECT * FROM youtube_connections WHERE id = ?')
      .get(result.connectionId);
    expect(dbRow.status).toBe('connected');
    expect(dbRow.encrypted_refresh_token).toBeTruthy();
    expect(dbRow.encrypted_refresh_token).not.toContain(rawRefreshToken);

    const decrypted = decryptSecret(
      {
        ciphertext: dbRow.encrypted_refresh_token,
        iv: dbRow.encryption_iv,
        tag: dbRow.encryption_tag,
      },
      encryptionKey
    );
    expect(decrypted).toBe(rawRefreshToken);

    // Status service never returns encrypted or plaintext tokens
    const status = await getYouTubeConnectionStatus({ verifyLive: false });
    expect(status.connected).toBe(true);
    expect(status.channel.channelTitle).toBe('Sample Science Studio');
    expect(JSON.stringify(status)).not.toContain(rawRefreshToken);
    expect(JSON.stringify(status)).not.toContain(dbRow.encrypted_refresh_token);
  });

  it('rejects mismatched CSRF state, access_denied cancellation, and missing channels', async () => {
    const { authUrl, stateCookieValue } = createYouTubeOAuthStart();
    const state = new URL(authUrl).searchParams.get('state');

    await expect(
      completeYouTubeOAuthCallback({
        code: 'code',
        state: 'wrong-state',
        stateCookieValue,
      })
    ).rejects.toMatchObject({ code: 'INVALID_OAUTH_STATE' });

    await expect(
      completeYouTubeOAuthCallback({
        oauthError: 'access_denied',
        state,
        stateCookieValue,
      })
    ).rejects.toMatchObject({ code: 'OAUTH_CANCELLED' });

    const noChannelFetch = createMockFetch(async (url) => {
      if (url.startsWith('https://oauth2.googleapis.com/token')) {
        return jsonResponse({
          access_token: 'mock-access',
          refresh_token: '1//mock-refresh',
        });
      }
      return jsonResponse({ items: [] });
    });

    await expect(
      completeYouTubeOAuthCallback({
        code: 'code',
        state,
        stateCookieValue,
        fetchImpl: noChannelFetch,
      })
    ).rejects.toMatchObject({ code: 'NO_CHANNEL_FOUND' });
  });

  it('refreshes tokens server-side, marks expired on invalid_grant, loads playlists & disconnects cleanly', async () => {
    const { authUrl, stateCookieValue } = createYouTubeOAuthStart();
    const state = new URL(authUrl).searchParams.get('state');
    const rawRefreshToken = '1//refresh-token-lifecycle-abc';

    await completeYouTubeOAuthCallback({
      code: 'auth-code',
      state,
      stateCookieValue,
      fetchImpl: createMockFetch(async (url) => {
        if (url.startsWith('https://oauth2.googleapis.com/token')) {
          return jsonResponse({
            access_token: 'access-initial',
            refresh_token: rawRefreshToken,
          });
        }
        return jsonResponse({
          items: [
            {
              id: 'UC_LIFECYCLE',
              snippet: { title: 'Lifecycle Channel', customUrl: '@lifecycle' },
              statistics: { subscriberCount: '50', videoCount: '5' },
            },
          ],
        });
      }),
    });

    // Valid token refresh + playlists retrieval
    const playlistFetch = createMockFetch(async (url) => {
      if (url.startsWith('https://oauth2.googleapis.com/token')) {
        return jsonResponse({ access_token: 'access-refreshed' });
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/playlists')) {
        return jsonResponse({
          items: [
            {
              id: 'PL_123',
              snippet: { title: 'Coding Explainers' },
              contentDetails: { itemCount: 12 },
            },
          ],
        });
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/videoCategories')) {
        return jsonResponse({
          items: [
            { id: '27', snippet: { title: 'Education', assignable: true } },
            { id: '99', snippet: { title: 'Hidden', assignable: false } },
          ],
        });
      }
      throw new Error(`Unexpected URL ${url}`);
    });

    const refreshed = await refreshYouTubeAccessToken({ fetchImpl: playlistFetch });
    expect(refreshed.accessToken).toBe('access-refreshed');

    const playlists = await listConnectedChannelPlaylists({ fetchImpl: playlistFetch });
    expect(playlists).toEqual([
      { id: 'PL_123', title: 'Coding Explainers', itemCount: 12 },
    ]);

    const categories = await listYouTubeCategories({ fetchImpl: playlistFetch });
    expect(categories.source).toBe('youtube');
    expect(categories.categories).toEqual([{ id: '27', title: 'Education' }]);

    // Expired/revoked token marks SQLite row expired
    const expiredFetch = createMockFetch(async () =>
      jsonResponse({ error: 'invalid_grant' }, 400)
    );
    await expect(
      refreshYouTubeAccessToken({ fetchImpl: expiredFetch })
    ).rejects.toBeInstanceOf(YouTubeTokenExpiredError);

    const statusAfterExpiry = await getYouTubeConnectionStatus({ verifyLive: false });
    expect(statusAfterExpiry.connected).toBe(false);
    expect(statusAfterExpiry.status).toBe('expired');

    // Reconnect then disconnect clears encrypted tokens
    const start2 = createYouTubeOAuthStart();
    await completeYouTubeOAuthCallback({
      code: 'auth-code-2',
      state: new URL(start2.authUrl).searchParams.get('state'),
      stateCookieValue: start2.stateCookieValue,
      fetchImpl: createMockFetch(async (url) => {
        if (url.startsWith('https://oauth2.googleapis.com/token')) {
          return jsonResponse({
            access_token: 'access-2',
            refresh_token: rawRefreshToken,
          });
        }
        return jsonResponse({
          items: [{ id: 'UC_LIFECYCLE', snippet: { title: 'Lifecycle Channel' }, statistics: {} }],
        });
      }),
    });

    let revokedUrl = '';
    const disconnectResult = await disconnectYouTubeConnection({
      fetchImpl: createMockFetch(async (url) => {
        revokedUrl = url;
        return new Response('', { status: 200 });
      }),
    });
    expect(disconnectResult).toEqual({ disconnected: true, revokedRemote: true });
    expect(revokedUrl).toContain('https://oauth2.googleapis.com/revoke');

    const db = getDatabase(process.env.DATABASE_PATH);
    const clearedRow = db
      .prepare('SELECT status, encrypted_refresh_token FROM youtube_connections WHERE channel_id = ?')
      .get('UC_LIFECYCLE');
    expect(clearedRow.status).toBe('revoked');
    expect(clearedRow.encrypted_refresh_token).toBeNull();
  });

  it('rejects missing or invalid OAuth configuration safely', async () => {
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;

    expect(() => createYouTubeOAuthStart()).toThrow(YouTubeOAuthNotConfiguredError);

    const token = await createSessionToken(sessionSecret);
    const res = await oauthStartRoute(
      new NextRequest('http://localhost:3000/api/youtube/oauth/start', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
        },
      })
    );
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.ok).toBe(false);
    expect(json.error.code).toBe('YOUTUBE_OAUTH_NOT_CONFIGURED');
    expect(json.error.message).not.toContain('GOOGLE_CLIENT_ID');
  });

  it('enforces owner authentication and CSRF across all Phase 5 YouTube API routes', async () => {
    const start401 = await oauthStartRoute(
      new NextRequest('http://localhost:3000/api/youtube/oauth/start', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
        },
      })
    );
    expect(start401.status).toBe(401);

    const callback401 = await oauthCallbackRoute(
      new NextRequest('http://localhost:3000/api/youtube/oauth/callback?code=x&state=y')
    );
    expect(callback401.status).toBe(401);

    const disconnect401 = await oauthDisconnectRoute(
      new NextRequest('http://localhost:3000/api/youtube/oauth/disconnect', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
        },
      })
    );
    expect(disconnect401.status).toBe(401);

    const status401 = await youtubeStatusRoute(
      new NextRequest('http://localhost:3000/api/youtube/status')
    );
    expect(status401.status).toBe(401);

    const playlists401 = await youtubePlaylistsRoute(
      new NextRequest('http://localhost:3000/api/youtube/playlists')
    );
    expect(playlists401.status).toBe(401);

    const categories401 = await youtubeCategoriesRoute(
      new NextRequest('http://localhost:3000/api/youtube/categories')
    );
    expect(categories401.status).toBe(401);

    // Cross-origin CSRF check even with valid cookie
    const token = await createSessionToken(sessionSecret);
    const csrf403 = await oauthStartRoute(
      new NextRequest('http://localhost:3000/api/youtube/oauth/start', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'https://evil.example',
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
        },
      })
    );
    expect(csrf403.status).toBe(403);
  });

  it('exercises full route handler flow (start -> callback redirect -> status -> playlists -> categories -> disconnect)', async () => {
    const token = await createSessionToken(sessionSecret);

    // 1. POST /api/youtube/oauth/start
    const startRes = await oauthStartRoute(
      new NextRequest('http://localhost:3000/api/youtube/oauth/start', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
        },
      })
    );
    expect(startRes.status).toBe(200);
    const startJson = await startRes.json();
    const state = new URL(startJson.data.authUrl).searchParams.get('state');
    const stateCookie = startRes.cookies.get(OAUTH_STATE_COOKIE_NAME)?.value;
    expect(stateCookie).toBeTruthy();

    // Stub global fetch for route handlers
    vi.stubGlobal(
      'fetch',
      createMockFetch(async (url) => {
        if (url.startsWith('https://oauth2.googleapis.com/token')) {
          return jsonResponse({
            access_token: 'route-access-token',
            refresh_token: '1//route-refresh-secret',
          });
        }
        if (url.startsWith('https://www.googleapis.com/youtube/v3/channels')) {
          return jsonResponse({
            items: [
              {
                id: 'UC_ROUTE_01',
                snippet: { title: 'Route Channel', customUrl: '@routechannel' },
                statistics: { subscriberCount: '900', videoCount: '12' },
              },
            ],
          });
        }
        if (url.startsWith('https://www.googleapis.com/youtube/v3/playlists')) {
          return jsonResponse({
            items: [{ id: 'PL_R1', snippet: { title: 'Shorts' }, contentDetails: { itemCount: 4 } }],
          });
        }
        if (url.startsWith('https://www.googleapis.com/youtube/v3/videoCategories')) {
          return jsonResponse({
            items: [{ id: '28', snippet: { title: 'Science & Technology', assignable: true } }],
          });
        }
        if (url.startsWith('https://oauth2.googleapis.com/revoke')) {
          return new Response('', { status: 200 });
        }
        throw new Error(`Unexpected global fetch: ${url}`);
      })
    );

    // 2. GET /api/youtube/oauth/callback
    const cbRes = await oauthCallbackRoute(
      new NextRequest(
        `http://localhost:3000/api/youtube/oauth/callback?code=route-code&state=${encodeURIComponent(
          state
        )}`,
        {
          headers: {
            cookie: `${SESSION_COOKIE_NAME}=${token}; ${OAUTH_STATE_COOKIE_NAME}=${stateCookie}`,
          },
        }
      )
    );
    expect(cbRes.status).toBe(307);
    expect(cbRes.headers.get('location')).toBe(
      'http://localhost:3000/integrations?youtube=connected'
    );

    // 3. GET /api/youtube/status
    const statusRes = await youtubeStatusRoute(
      new NextRequest('http://localhost:3000/api/youtube/status?verify=1', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
      })
    );
    expect(statusRes.status).toBe(200);
    const statusJson = await statusRes.json();
    expect(statusJson.data.connected).toBe(true);
    expect(statusJson.data.channel.channelId).toBe('UC_ROUTE_01');
    expect(JSON.stringify(statusJson)).not.toContain('route-refresh-secret');

    // 4. GET /api/youtube/playlists & GET /api/youtube/categories
    const plRes = await youtubePlaylistsRoute(
      new NextRequest('http://localhost:3000/api/youtube/playlists', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
      })
    );
    expect(plRes.status).toBe(200);
    expect((await plRes.json()).data.playlists).toHaveLength(1);

    const catRes = await youtubeCategoriesRoute(
      new NextRequest('http://localhost:3000/api/youtube/categories?region=US', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
      })
    );
    expect(catRes.status).toBe(200);
    expect((await catRes.json()).data.categories[0].title).toBe(
      'Science & Technology'
    );

    // 5. POST /api/youtube/oauth/disconnect
    const discRes = await oauthDisconnectRoute(
      new NextRequest('http://localhost:3000/api/youtube/oauth/disconnect', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
        },
      })
    );
    expect(discRes.status).toBe(200);
    expect((await discRes.json()).data.disconnected).toBe(true);
  });

  it('keeps docs/GOOGLE_CLOUD_SETUP.md, in-app setup guide, and src/lib/env.js synchronized without secrets', async () => {
    const markdown = await fsp.readFile(
      path.join(process.cwd(), 'docs', 'GOOGLE_CLOUD_SETUP.md'),
      'utf8'
    );

    // All 10 steps present in both Markdown and shared guide module
    expect(GOOGLE_CLOUD_SETUP_STEPS).toHaveLength(10);
    for (const step of GOOGLE_CLOUD_SETUP_STEPS) {
      expect(markdown).toContain(`## Step ${step.number}:`);
      if (step.url) {
        expect(markdown).toContain(step.url);
      }
    }

    // Callback URI matches actual env default and route
    const env = getServerEnv({});
    expect(DEFAULT_LOCAL_CALLBACK_URI).toBe(env.GOOGLE_OAUTH_REDIRECT_URI);
    expect(markdown).toContain(env.GOOGLE_OAUTH_REDIRECT_URI);
    expect(ENV_LOCAL_TEMPLATE).toContain(env.GOOGLE_OAUTH_REDIRECT_URI);

    // Phase 5 vs Phase 6 scopes separated clearly
    expect(OAUTH_SCOPES_BY_PHASE.find((s) => s.activeNow)?.scope).toBe(
      'https://www.googleapis.com/auth/youtube.readonly'
    );
    expect(markdown).toContain('https://www.googleapis.com/auth/youtube.readonly');
    expect(markdown).toContain('https://www.googleapis.com/auth/youtube.upload');

    // Key generation command & required env vars present
    expect(markdown).toContain(KEY_GENERATION_COMMAND);
    for (const key of [
      'APP_BASE_URL',
      'OWNER_ACCESS_PASSWORD',
      'OWNER_SESSION_SECRET',
      'GEMINI_API_KEY',
      'YOUTUBE_API_KEY',
      'GOOGLE_CLIENT_ID',
      'GOOGLE_CLIENT_SECRET',
      'GOOGLE_OAUTH_REDIRECT_URI',
      'TOKEN_ENCRYPTION_KEY',
    ]) {
      expect(markdown).toContain(key);
      expect(ENV_LOCAL_TEMPLATE).toContain(key);
    }

    // README links to the Google Cloud Setup Guide
    const readme = await fsp.readFile(path.join(process.cwd(), 'README.md'), 'utf8');
    expect(readme).toContain('docs/GOOGLE_CLOUD_SETUP.md');
  });
});
