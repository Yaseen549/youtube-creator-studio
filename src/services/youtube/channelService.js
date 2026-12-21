import { getDatabase, withTransaction } from '@/lib/db/database';
import { getIntegrationReadiness, getServerEnv } from '@/lib/env';
import { redactSensitiveText } from '@/services/security/redact';
import {
  fetchAuthenticatedYouTubeChannel,
  hasUploadPermission,
  refreshYouTubeAccessToken,
  YouTubeOAuthError,
  YouTubeTokenExpiredError,
} from '@/services/youtube/oauthService';

const YOUTUBE_PLAYLISTS_ENDPOINT = 'https://www.googleapis.com/youtube/v3/playlists';
const YOUTUBE_CATEGORIES_ENDPOINT = 'https://www.googleapis.com/youtube/v3/videoCategories';

const FALLBACK_CATEGORIES = [
  { id: '27', title: 'Education' },
  { id: '28', title: 'Science & Technology' },
  { id: '24', title: 'Entertainment' },
  { id: '1', title: 'Film & Animation' },
  { id: '20', title: 'Gaming' },
  { id: '22', title: 'People & Blogs' },
  { id: '26', title: 'Howto & Style' },
  { id: '25', title: 'News & Politics' },
];

function sanitizeConnectionRow(row) {
  if (!row) return null;
  let grantedScopes = [];
  try {
    grantedScopes = JSON.parse(row.granted_scopes || '[]');
  } catch {
    grantedScopes = [];
  }

  return {
    id: row.id,
    channelId: row.channel_id,
    channelTitle: row.channel_title,
    channelHandle: row.channel_handle,
    channelAvatarUrl: row.channel_avatar_url,
    channelDescription: row.channel_description || '',
    subscriberCount:
      row.subscriber_count !== null && row.subscriber_count !== undefined
        ? Number(row.subscriber_count)
        : null,
    videoCount:
      row.video_count !== null && row.video_count !== undefined
        ? Number(row.video_count)
        : null,
    hiddenSubscriberCount: Boolean(row.hidden_subscriber_count),
    status: row.status,
    grantedScopes,
    hasUploadPermission: hasUploadPermission(grantedScopes),
    lastVerifiedAt: row.last_verified_at,
    lastErrorMessage: row.last_error_message || null,
  };
}

/**
 * Returns sanitized YouTube connection & channel status (never returns tokens/secrets).
 * When `verifyLive` is true and a connection is active, refreshes access token and syncs latest channel details.
 */
export async function getYouTubeConnectionStatus({
  verifyLive = false,
  fetchImpl = fetch,
  rawEnv = process.env,
  dbPath,
} = {}) {
  const readiness = getIntegrationReadiness(rawEnv);
  const db = getDatabase(dbPath);

  const row = db
    .prepare(
      `SELECT id, channel_id, channel_title, channel_handle, channel_avatar_url,
              channel_description, subscriber_count, video_count, hidden_subscriber_count,
              granted_scopes, status, last_verified_at, last_error_message
       FROM youtube_connections
       WHERE status <> 'revoked'
       ORDER BY updated_at DESC
       LIMIT 1`
    )
    .get();

  if (!row) {
    return {
      oauthConfigured: readiness.youtube.oauthConfigured,
      apiKeyConfigured: readiness.youtube.apiKeyConfigured,
      connected: false,
      hasUploadPermission: false,
      status: 'disconnected',
      channel: null,
    };
  }

  if (verifyLive && row.status === 'connected') {
    try {
      const { accessToken } = await refreshYouTubeAccessToken({
        connectionId: row.id,
        fetchImpl,
        rawEnv,
        dbPath,
      });
      const freshChannel = await fetchAuthenticatedYouTubeChannel(
        accessToken,
        fetchImpl
      );
      const nowIso = new Date().toISOString();

      withTransaction((tx) => {
        tx.prepare(
          `UPDATE youtube_connections
           SET channel_title = ?,
               channel_handle = ?,
               channel_avatar_url = ?,
               channel_description = ?,
               subscriber_count = ?,
               video_count = ?,
               hidden_subscriber_count = ?,
               last_verified_at = ?,
               last_error_message = NULL,
               updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           WHERE id = ?`
        ).run(
          freshChannel.channelTitle,
          freshChannel.channelHandle,
          freshChannel.channelAvatarUrl,
          freshChannel.channelDescription,
          freshChannel.subscriberCount,
          freshChannel.videoCount,
          freshChannel.hiddenSubscriberCount ? 1 : 0,
          nowIso,
          row.id
        );
      }, dbPath);

      const updated = db
        .prepare(
          `SELECT id, channel_id, channel_title, channel_handle, channel_avatar_url,
                  channel_description, subscriber_count, video_count, hidden_subscriber_count,
                  granted_scopes, status, last_verified_at, last_error_message
           FROM youtube_connections WHERE id = ?`
        )
        .get(row.id);

      const sanitized = sanitizeConnectionRow(updated);
      return {
        oauthConfigured: readiness.youtube.oauthConfigured,
        apiKeyConfigured: readiness.youtube.apiKeyConfigured,
        connected: updated.status === 'connected',
        hasUploadPermission: Boolean(sanitized?.hasUploadPermission),
        status: updated.status,
        channel: sanitized,
      };
    } catch (error) {
      if (error instanceof YouTubeTokenExpiredError) {
        const expiredRow = db
          .prepare(
            `SELECT id, channel_id, channel_title, channel_handle, channel_avatar_url,
                    channel_description, subscriber_count, video_count, hidden_subscriber_count,
                    granted_scopes, status, last_verified_at, last_error_message
             FROM youtube_connections WHERE id = ?`
          )
          .get(row.id);
        return {
          oauthConfigured: readiness.youtube.oauthConfigured,
          apiKeyConfigured: readiness.youtube.apiKeyConfigured,
          connected: false,
          hasUploadPermission: false,
          status: 'expired',
          channel: sanitizeConnectionRow(expiredRow),
        };
      }
      throw error;
    }
  }

  const sanitized = sanitizeConnectionRow(row);
  return {
    oauthConfigured: readiness.youtube.oauthConfigured,
    apiKeyConfigured: readiness.youtube.apiKeyConfigured,
    connected: row.status === 'connected',
    hasUploadPermission: row.status === 'connected' && Boolean(sanitized?.hasUploadPermission),
    status: row.status,
    channel: sanitized,
  };
}

/**
 * Lists playlists for the connected YouTube channel using OAuth (`youtube.readonly`).
 */
export async function listConnectedChannelPlaylists({
  fetchImpl = fetch,
  rawEnv = process.env,
  dbPath,
} = {}) {
  const { accessToken } = await refreshYouTubeAccessToken({
    fetchImpl,
    rawEnv,
    dbPath,
  });

  const url = new URL(YOUTUBE_PLAYLISTS_ENDPOINT);
  url.searchParams.set('part', 'snippet,contentDetails');
  url.searchParams.set('mine', 'true');
  url.searchParams.set('maxResults', '50');

  const response = await fetchImpl(url.toString(), {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: 'no-store',
  });

  let payload = {};
  try {
    payload = await response.json();
  } catch {
    payload = {};
  }

  if (response.status === 401) {
    throw new YouTubeTokenExpiredError();
  }

  if (!response.ok) {
    const safeMsg = redactSensitiveText(payload?.error?.message || '');
    if (response.status === 403 && /quota/i.test(safeMsg)) {
      throw new YouTubeOAuthError(
        'QUOTA_EXCEEDED',
        'Daily YouTube limit reached. Please try again later.',
        429
      );
    }
    throw new YouTubeOAuthError(
      'PLAYLISTS_FETCH_FAILED',
      'Could not load playlists from YouTube right now.',
      502
    );
  }

  const items = Array.isArray(payload.items) ? payload.items : [];
  return items.map((pl) => ({
    id: pl.id,
    title: pl.snippet?.title || 'Untitled Playlist',
    itemCount: pl.contentDetails?.itemCount ?? 0,
  }));
}

/**
 * Fetches assignable YouTube video categories for a region.
 * Uses connected OAuth access token when available, or optional read-only YOUTUBE_API_KEY,
 * falling back cleanly to standard categories if neither is configured yet.
 */
export async function listYouTubeCategories({
  regionCode = 'US',
  fetchImpl = fetch,
  rawEnv = process.env,
  dbPath,
} = {}) {
  const env = getServerEnv(rawEnv);
  const url = new URL(YOUTUBE_CATEGORIES_ENDPOINT);
  url.searchParams.set('part', 'snippet');
  url.searchParams.set('regionCode', regionCode);

  const headers = {};
  let hasAuth = false;

  try {
    const { accessToken } = await refreshYouTubeAccessToken({
      fetchImpl,
      rawEnv,
      dbPath,
    });
    headers.Authorization = `Bearer ${accessToken}`;
    hasAuth = true;
  } catch {
    if (env.YOUTUBE_API_KEY.trim()) {
      url.searchParams.set('key', env.YOUTUBE_API_KEY.trim());
      hasAuth = true;
    }
  }

  if (!hasAuth) {
    return {
      source: 'default',
      categories: FALLBACK_CATEGORIES,
    };
  }

  try {
    const response = await fetchImpl(url.toString(), {
      headers,
      cache: 'no-store',
    });
    if (!response.ok) {
      return {
        source: 'default',
        categories: FALLBACK_CATEGORIES,
      };
    }

    const payload = await response.json();
    const items = (Array.isArray(payload.items) ? payload.items : [])
      .filter((item) => item.snippet?.assignable !== false)
      .map((item) => ({
        id: item.id,
        title: item.snippet?.title || 'Category',
      }));

    return {
      source: 'youtube',
      categories: items.length > 0 ? items : FALLBACK_CATEGORIES,
    };
  } catch {
    return {
      source: 'default',
      categories: FALLBACK_CATEGORIES,
    };
  }
}
