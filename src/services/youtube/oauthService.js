import crypto from 'node:crypto';
import { getDatabase, withTransaction } from '@/lib/db/database';
import { getServerEnv, validateCapabilityEnv } from '@/lib/env';
import { decryptSecret, encryptSecret } from '@/services/security/encryption';
import { redactSensitiveText } from '@/services/security/redact';

export const OAUTH_STATE_COOKIE_NAME = 'creator_studio_yt_oauth';
export const YOUTUBE_READONLY_SCOPE = 'https://www.googleapis.com/auth/youtube.readonly';
export const YOUTUBE_UPLOAD_SCOPE = 'https://www.googleapis.com/auth/youtube.upload';
export const YOUTUBE_PHASE5_SCOPES = [YOUTUBE_READONLY_SCOPE];
export const YOUTUBE_PUBLISHING_SCOPES = [
  YOUTUBE_READONLY_SCOPE,
  YOUTUBE_UPLOAD_SCOPE,
];

export function hasUploadPermission(grantedScopes) {
  if (!Array.isArray(grantedScopes)) return false;
  return grantedScopes.some(
    (scope) =>
      scope === YOUTUBE_UPLOAD_SCOPE ||
      scope === 'https://www.googleapis.com/auth/youtube'
  );
}

const GOOGLE_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const GOOGLE_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
const YOUTUBE_CHANNELS_ENDPOINT = 'https://www.googleapis.com/youtube/v3/channels';

export class YouTubeOAuthNotConfiguredError extends Error {
  constructor(message) {
    super(
      message ||
        'YouTube connection setup is incomplete. Follow the setup guide to connect your channel.'
    );
    this.name = 'YouTubeOAuthNotConfiguredError';
    this.code = 'YOUTUBE_OAUTH_NOT_CONFIGURED';
  }
}

export class YouTubeOAuthError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'YouTubeOAuthError';
    this.code = code;
    this.status = status;
  }
}

export class YouTubeTokenExpiredError extends Error {
  constructor(message) {
    super(
      message ||
        'Your YouTube connection has expired or been revoked. Please reconnect your account.'
    );
    this.name = 'YouTubeTokenExpiredError';
    this.code = 'YOUTUBE_TOKEN_EXPIRED';
  }
}

function toBase64Url(buf) {
  return Buffer.from(buf)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function fromBase64Url(value) {
  const padded =
    value.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((value.length + 3) % 4);
  return Buffer.from(padded, 'base64');
}

function getOAuthCookieSigningSecret(rawEnv = process.env) {
  const env = getServerEnv(rawEnv);
  // Derive a dedicated signing key using TOKEN_ENCRYPTION_KEY (never raw client secret)
  return crypto
    .createHash('sha256')
    .update(`yt-oauth-state:${env.TOKEN_ENCRYPTION_KEY}:${env.OWNER_SESSION_SECRET}`)
    .digest();
}

function signStateCookiePayload(payloadObj, rawEnv = process.env) {
  const json = JSON.stringify(payloadObj);
  const payloadB64 = toBase64Url(Buffer.from(json, 'utf8'));
  const sig = crypto
    .createHmac('sha256', getOAuthCookieSigningSecret(rawEnv))
    .update(payloadB64)
    .digest();
  return `${payloadB64}.${toBase64Url(sig)}`;
}

export function verifyStateCookiePayload(cookieValue, rawEnv = process.env) {
  if (!cookieValue || typeof cookieValue !== 'string') {
    return { valid: false, reason: 'missing' };
  }
  const parts = cookieValue.split('.');
  if (parts.length !== 2) {
    return { valid: false, reason: 'malformed' };
  }

  const [payloadB64, sigB64] = parts;
  const expectedSig = toBase64Url(
    crypto
      .createHmac('sha256', getOAuthCookieSigningSecret(rawEnv))
      .update(payloadB64)
      .digest()
  );

  const a = Buffer.from(sigB64, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: 'signature' };
  }

  try {
    const parsed = JSON.parse(fromBase64Url(payloadB64).toString('utf8'));
    if (
      !parsed.state ||
      !parsed.codeVerifier ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Math.floor(Date.now() / 1000)
    ) {
      return { valid: false, reason: 'expired' };
    }
    return { valid: true, payload: parsed };
  } catch {
    return { valid: false, reason: 'invalid_payload' };
  }
}

export function getOAuthStateCookieOptions(isProd) {
  return {
    name: OAUTH_STATE_COOKIE_NAME,
    httpOnly: true,
    sameSite: 'lax',
    secure: Boolean(isProd),
    path: '/',
    maxAge: 600, // 10 minutes
  };
}

/**
 * Generates Google OAuth 2.0 authorization URL with PKCE (S256) and CSRF state cookie.
 * Requests `youtube.readonly` + `youtube.upload` so connected channels can read playlists
 * and upload reviewed videos safely.
 */
export function createYouTubeOAuthStart(rawEnv = process.env, { scopes } = {}) {
  const check = validateCapabilityEnv('youtube_oauth', rawEnv);
  if (!check.valid) {
    throw new YouTubeOAuthNotConfiguredError();
  }

  const requestedScopes =
    Array.isArray(scopes) && scopes.length > 0 ? scopes : YOUTUBE_PUBLISHING_SCOPES;

  const env = getServerEnv(rawEnv);
  const state = toBase64Url(crypto.randomBytes(32));
  const codeVerifier = toBase64Url(crypto.randomBytes(32));
  const codeChallenge = toBase64Url(
    crypto.createHash('sha256').update(codeVerifier).digest()
  );

  const authUrl = new URL(GOOGLE_AUTH_ENDPOINT);
  authUrl.searchParams.set('client_id', env.GOOGLE_CLIENT_ID.trim());
  authUrl.searchParams.set('redirect_uri', env.GOOGLE_OAUTH_REDIRECT_URI.trim());
  authUrl.searchParams.set('response_type', 'code');
  authUrl.searchParams.set('scope', requestedScopes.join(' '));
  authUrl.searchParams.set('access_type', 'offline');
  authUrl.searchParams.set('include_granted_scopes', 'true');
  authUrl.searchParams.set('prompt', 'consent select_account');
  authUrl.searchParams.set('state', state);
  authUrl.searchParams.set('code_challenge', codeChallenge);
  authUrl.searchParams.set('code_challenge_method', 'S256');

  const signedCookie = signStateCookiePayload(
    {
      state,
      codeVerifier,
      exp: Math.floor(Date.now() / 1000) + 600,
    },
    rawEnv
  );

  return {
    authUrl: authUrl.toString(),
    stateCookieValue: signedCookie,
  };
}

/**
 * Calls YouTube Data API v3 `channels.list` (`mine=true`) for the authenticated channel.
 */
export async function fetchAuthenticatedYouTubeChannel(accessToken, fetchImpl = fetch) {
  const url = new URL(YOUTUBE_CHANNELS_ENDPOINT);
  url.searchParams.set('part', 'snippet,statistics');
  url.searchParams.set('mine', 'true');

  const response = await fetchImpl(url.toString(), {
    headers: {
      Authorization: `Bearer ${accessToken}`,
    },
    cache: 'no-store',
  });

  if (response.status === 401) {
    throw new YouTubeTokenExpiredError();
  }

  let payload = {};
  try {
    payload = await response.json();
  } catch {
    payload = {};
  }

  if (!response.ok) {
    const safeReason = redactSensitiveText(payload?.error?.message || '');
    if (response.status === 403 && /quota/i.test(safeReason)) {
      throw new YouTubeOAuthError(
        'QUOTA_EXCEEDED',
        'Daily YouTube data limit reached. Please try again later.',
        429
      );
    }
    throw new YouTubeOAuthError(
      'CHANNEL_FETCH_FAILED',
      'Could not load your YouTube channel details. Please try reconnecting.',
      502
    );
  }

  const items = Array.isArray(payload.items) ? payload.items : [];
  if (items.length === 0) {
    throw new YouTubeOAuthError(
      'NO_CHANNEL_FOUND',
      'No YouTube channel was found for the selected Google account.',
      404
    );
  }

  // Google returns the exact channel authenticated by the selected OAuth account/brand channel
  const channel = items[0];
  const snippet = channel.snippet || {};
  const stats = channel.statistics || {};
  const thumbnails = snippet.thumbnails || {};
  const avatarUrl =
    thumbnails.high?.url || thumbnails.medium?.url || thumbnails.default?.url || null;

  const hiddenSubscribers = Boolean(stats.hiddenSubscriberCount);
  const subscriberCount =
    !hiddenSubscribers && stats.subscriberCount !== undefined
      ? Number(stats.subscriberCount)
      : null;
  const videoCount =
    stats.videoCount !== undefined ? Number(stats.videoCount) : null;

  return {
    channelId: channel.id,
    channelTitle: snippet.title || 'YouTube Channel',
    channelHandle: snippet.customUrl || null,
    channelAvatarUrl: avatarUrl,
    channelDescription: snippet.description || '',
    subscriberCount: Number.isFinite(subscriberCount) ? subscriberCount : null,
    hiddenSubscriberCount: hiddenSubscribers,
    videoCount: Number.isFinite(videoCount) ? videoCount : null,
  };
}

/**
 * Handles Google OAuth 2.0 callback: verifies CSRF state, exchanges code server-side,
 * fetches authenticated channel info, encrypts refresh token with AES-256-GCM, and saves in SQLite.
 */
export async function completeYouTubeOAuthCallback({
  code,
  state,
  oauthError,
  stateCookieValue,
  fetchImpl = fetch,
  rawEnv = process.env,
  dbPath,
}) {
  if (oauthError) {
    if (oauthError === 'access_denied') {
      throw new YouTubeOAuthError(
        'OAUTH_CANCELLED',
        'YouTube connection was cancelled before permissions were approved.',
        400
      );
    }
    throw new YouTubeOAuthError(
      'OAUTH_PROVIDER_ERROR',
      'Google did not complete the sign-in request. Please try connecting again.',
      400
    );
  }

  const check = validateCapabilityEnv('youtube_oauth', rawEnv);
  if (!check.valid) {
    throw new YouTubeOAuthNotConfiguredError();
  }

  const verifiedState = verifyStateCookiePayload(stateCookieValue, rawEnv);
  if (!verifiedState.valid || !state || verifiedState.payload.state !== state) {
    throw new YouTubeOAuthError(
      'INVALID_OAUTH_STATE',
      'Connection session expired or could not be verified. Please start connecting again.',
      400
    );
  }

  if (!code || typeof code !== 'string') {
    throw new YouTubeOAuthError(
      'MISSING_AUTH_CODE',
      'Authorization code was missing from Google callback.',
      400
    );
  }

  const env = getServerEnv(rawEnv);
  const tokenBody = new URLSearchParams({
    code,
    client_id: env.GOOGLE_CLIENT_ID.trim(),
    client_secret: env.GOOGLE_CLIENT_SECRET.trim(),
    redirect_uri: env.GOOGLE_OAUTH_REDIRECT_URI.trim(),
    grant_type: 'authorization_code',
    code_verifier: verifiedState.payload.codeVerifier,
  });

  const tokenResponse = await fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenBody.toString(),
    cache: 'no-store',
  });

  let tokenPayload = {};
  try {
    tokenPayload = await tokenResponse.json();
  } catch {
    tokenPayload = {};
  }

  if (!tokenResponse.ok || !tokenPayload.access_token) {
    throw new YouTubeOAuthError(
      'TOKEN_EXCHANGE_FAILED',
      'Could not complete YouTube authorization. Please verify your app settings and try again.',
      502
    );
  }

  const channel = await fetchAuthenticatedYouTubeChannel(
    tokenPayload.access_token,
    fetchImpl
  );

  const grantedScopes =
    typeof tokenPayload.scope === 'string' && tokenPayload.scope.trim()
      ? tokenPayload.scope.trim().split(/\s+/)
      : YOUTUBE_PUBLISHING_SCOPES;

  const db = getDatabase(dbPath);
  const existingRow = db
    .prepare('SELECT id, encrypted_refresh_token, encryption_iv, encryption_tag, key_version FROM youtube_connections WHERE channel_id = ?')
    .get(channel.channelId);

  let encryptedToken;
  if (tokenPayload.refresh_token) {
    encryptedToken = encryptSecret(
      tokenPayload.refresh_token,
      env.TOKEN_ENCRYPTION_KEY
    );
  } else if (existingRow?.encrypted_refresh_token) {
    encryptedToken = {
      ciphertext: existingRow.encrypted_refresh_token,
      iv: existingRow.encryption_iv,
      tag: existingRow.encryption_tag,
      keyVersion: existingRow.key_version || 1,
    };
  } else {
    throw new YouTubeOAuthError(
      'MISSING_REFRESH_TOKEN',
      'Google did not return a long-term refresh token. Please remove prior app access in your Google Account and reconnect.',
      400
    );
  }

  const connectionId = existingRow?.id || crypto.randomUUID();
  const nowIso = new Date().toISOString();

  withTransaction((tx) => {
    // Keep single active connected channel cleanly
    tx.prepare(
      `UPDATE youtube_connections
       SET status = 'revoked',
           encrypted_refresh_token = NULL,
           encryption_iv = NULL,
           encryption_tag = NULL,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE channel_id <> ? AND status = 'connected'`
    ).run(channel.channelId);

    tx.prepare(
      `INSERT INTO youtube_connections (
         id, channel_id, channel_title, channel_handle, channel_avatar_url,
         channel_description, subscriber_count, video_count, hidden_subscriber_count,
         granted_scopes, encrypted_refresh_token, encryption_iv, encryption_tag,
         key_version, status, last_error_message, last_verified_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'connected', NULL, ?)
       ON CONFLICT(channel_id) DO UPDATE SET
         channel_title = excluded.channel_title,
         channel_handle = excluded.channel_handle,
         channel_avatar_url = excluded.channel_avatar_url,
         channel_description = excluded.channel_description,
         subscriber_count = excluded.subscriber_count,
         video_count = excluded.video_count,
         hidden_subscriber_count = excluded.hidden_subscriber_count,
         granted_scopes = excluded.granted_scopes,
         encrypted_refresh_token = excluded.encrypted_refresh_token,
         encryption_iv = excluded.encryption_iv,
         encryption_tag = excluded.encryption_tag,
         key_version = excluded.key_version,
         status = 'connected',
         last_error_message = NULL,
         last_verified_at = excluded.last_verified_at,
         updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
    ).run(
      connectionId,
      channel.channelId,
      channel.channelTitle,
      channel.channelHandle,
      channel.channelAvatarUrl,
      channel.channelDescription,
      channel.subscriberCount,
      channel.videoCount,
      channel.hiddenSubscriberCount ? 1 : 0,
      JSON.stringify(grantedScopes),
      encryptedToken.ciphertext,
      encryptedToken.iv,
      encryptedToken.tag,
      encryptedToken.keyVersion || 1,
      nowIso
    );
  }, dbPath);

  return {
    connectionId,
    channel,
    grantedScopes,
  };
}

function markConnectionExpired(connectionId, message, dbPath) {
  withTransaction((tx) => {
    tx.prepare(
      `UPDATE youtube_connections
       SET status = 'expired',
           last_error_message = ?,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`
    ).run(message, connectionId);
  }, dbPath);
}

/**
 * Refreshes a short-lived Google OAuth access token server-side from the encrypted refresh token.
 * Never returns or logs the refresh token or client secret.
 */
export async function refreshYouTubeAccessToken({
  connectionId,
  fetchImpl = fetch,
  rawEnv = process.env,
  dbPath,
} = {}) {
  const check = validateCapabilityEnv('youtube_oauth', rawEnv);
  if (!check.valid) {
    throw new YouTubeOAuthNotConfiguredError();
  }

  const db = getDatabase(dbPath);
  const conn = connectionId
    ? db.prepare('SELECT * FROM youtube_connections WHERE id = ?').get(connectionId)
    : db
        .prepare("SELECT * FROM youtube_connections WHERE status = 'connected' ORDER BY updated_at DESC LIMIT 1")
        .get();

  if (!conn || conn.status !== 'connected' || !conn.encrypted_refresh_token) {
    throw new YouTubeTokenExpiredError('No connected YouTube channel found.');
  }

  const env = getServerEnv(rawEnv);
  let refreshToken;
  try {
    refreshToken = decryptSecret(
      {
        ciphertext: conn.encrypted_refresh_token,
        iv: conn.encryption_iv,
        tag: conn.encryption_tag,
      },
      env.TOKEN_ENCRYPTION_KEY
    );
  } catch {
    markConnectionExpired(
      conn.id,
      'Your saved YouTube connection could not be unlocked. Please reconnect your account.',
      dbPath
    );
    throw new YouTubeTokenExpiredError(
      'Your saved YouTube connection could not be unlocked. Please reconnect your account.'
    );
  }

  const body = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID.trim(),
    client_secret: env.GOOGLE_CLIENT_SECRET.trim(),
    refresh_token: refreshToken,
    grant_type: 'refresh_token',
  });

  const response = await fetchImpl(GOOGLE_TOKEN_ENDPOINT, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
    cache: 'no-store',
  });

  let payload = {};
  try {
    payload = await response.json();
  } catch {
    payload = {};
  }

  if (!response.ok || !payload.access_token) {
    const errorCode = payload?.error || '';
    if (response.status === 400 || response.status === 401 || errorCode === 'invalid_grant') {
      const msg =
        'Your YouTube connection has expired or been revoked. Please reconnect your account.';
      markConnectionExpired(conn.id, msg, dbPath);
      throw new YouTubeTokenExpiredError(msg);
    }
    throw new YouTubeOAuthError(
      'TOKEN_REFRESH_FAILED',
      'Could not refresh your YouTube session right now. Please try again.',
      502
    );
  }

  return {
    accessToken: payload.access_token,
    connection: conn,
  };
}

/**
 * Revokes the stored refresh token with Google (best-effort) and clears encrypted tokens in SQLite.
 */
export async function disconnectYouTubeConnection({
  fetchImpl = fetch,
  rawEnv = process.env,
  dbPath,
} = {}) {
  const db = getDatabase(dbPath);
  const activeRows = db
    .prepare("SELECT * FROM youtube_connections WHERE status IN ('connected', 'expired', 'error')")
    .all();

  if (activeRows.length === 0) {
    return { disconnected: true, revokedRemote: false };
  }

  const env = getServerEnv(rawEnv);
  let revokedRemote = false;

  for (const row of activeRows) {
    if (row.encrypted_refresh_token && env.TOKEN_ENCRYPTION_KEY.trim()) {
      try {
        const token = decryptSecret(
          {
            ciphertext: row.encrypted_refresh_token,
            iv: row.encryption_iv,
            tag: row.encryption_tag,
          },
          env.TOKEN_ENCRYPTION_KEY
        );
        const revokeRes = await fetchImpl(
          `${GOOGLE_REVOKE_ENDPOINT}?token=${encodeURIComponent(token)}`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            cache: 'no-store',
          }
        );
        if (revokeRes.ok) {
          revokedRemote = true;
        }
      } catch {
        // Always still remove local encrypted tokens even if remote revoke fails
      }
    }
  }

  withTransaction((tx) => {
    tx.prepare(
      `UPDATE youtube_connections
       SET status = 'revoked',
           encrypted_refresh_token = NULL,
           encryption_iv = NULL,
           encryption_tag = NULL,
           last_error_message = NULL,
           updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE status IN ('connected', 'expired', 'error')`
    ).run();
  }, dbPath);

  return { disconnected: true, revokedRemote };
}
