import { z } from 'zod';
import { getAuthBoundaryState } from '@/services/security/session';

const positiveInt = (fallback) =>
  z.coerce.number().int().positive().catch(fallback);

const nonEmptyString = (fallback) =>
  z.string().trim().min(1).catch(fallback);

function isValidHttpUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function isValid32ByteSecret(value) {
  const trimmed = (value || '').trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) return true;
  try {
    if (Buffer.from(trimmed, 'base64').length === 32) return true;
  } catch {
    // Fall through to length check
  }
  return trimmed.length >= 32;
}

/**
 * Reads server environment variables safely per field.
 * Preserves NODE_ENV and security variables strictly without ever resetting
 * NODE_ENV to "development" when an unrelated optional variable is malformed.
 */
export function getServerEnv(rawEnv = process.env) {
  const baseUrlParsed = z
    .string()
    .url()
    .safeParse(rawEnv.APP_BASE_URL || 'http://localhost:3000');

  return {
    NODE_ENV: rawEnv.NODE_ENV || 'production',
    APP_BASE_URL: baseUrlParsed.success
      ? baseUrlParsed.data
      : rawEnv.APP_BASE_URL || '',
    STUDIO_NAME: nonEmptyString('Creator Studio').parse(rawEnv.STUDIO_NAME),
    OWNER_ACCESS_PASSWORD: rawEnv.OWNER_ACCESS_PASSWORD || '',
    OWNER_SESSION_SECRET: rawEnv.OWNER_SESSION_SECRET || '',
    TOKEN_ENCRYPTION_KEY: rawEnv.TOKEN_ENCRYPTION_KEY || '',
    DATABASE_PATH: nonEmptyString('./data/creator-studio.db').parse(
      rawEnv.DATABASE_PATH
    ),
    STORAGE_PATH: nonEmptyString('./storage').parse(rawEnv.STORAGE_PATH),
    AI_PROVIDER: nonEmptyString('gemini').parse(rawEnv.AI_PROVIDER),
    GEMINI_API_KEY: rawEnv.GEMINI_API_KEY || '',
    GEMINI_MODEL: nonEmptyString('gemini-2.5-flash').parse(rawEnv.GEMINI_MODEL),
    IMAGE_PROVIDER: nonEmptyString('none').parse(rawEnv.IMAGE_PROVIDER),
    GOOGLE_CLIENT_ID: rawEnv.GOOGLE_CLIENT_ID || '',
    GOOGLE_CLIENT_SECRET: rawEnv.GOOGLE_CLIENT_SECRET || '',
    GOOGLE_OAUTH_REDIRECT_URI: nonEmptyString(
      'http://localhost:3000/api/youtube/oauth/callback'
    ).parse(rawEnv.GOOGLE_OAUTH_REDIRECT_URI),
    // Optional public read-only key; NEVER grants YouTube upload or channel write access
    YOUTUBE_API_KEY: rawEnv.YOUTUBE_API_KEY || '',
    MAX_VIDEO_SIZE_MB: positiveInt(512).parse(rawEnv.MAX_VIDEO_SIZE_MB),
    YOUTUBE_UPLOAD_CHUNK_BYTES: positiveInt(3145728).parse(
      rawEnv.YOUTUBE_UPLOAD_CHUNK_BYTES
    ),
    DEFAULT_TIMEZONE: nonEmptyString('UTC').parse(rawEnv.DEFAULT_TIMEZONE),
    FFPROBE_PATH: rawEnv.FFPROBE_PATH || '',
  };
}

/**
 * Validates environment variables required for a specific server capability.
 * Produces clear diagnostic messages without ever exposing secret values.
 * @param {'auth' | 'database' | 'storage' | 'ai' | 'youtube_oauth'} capability
 * @param {Record<string, string | undefined>} rawEnv
 */
export function validateCapabilityEnv(capability, rawEnv = process.env) {
  const env = getServerEnv(rawEnv);
  const missing = [];
  const invalid = [];

  if (capability === 'auth') {
    if (!env.OWNER_ACCESS_PASSWORD.trim()) missing.push('OWNER_ACCESS_PASSWORD');
    if (!env.OWNER_SESSION_SECRET.trim()) {
      missing.push('OWNER_SESSION_SECRET');
    } else if (env.OWNER_SESSION_SECRET.trim().length < 32) {
      invalid.push('OWNER_SESSION_SECRET must be at least 32 characters.');
    }
  } else if (capability === 'database') {
    if (!env.DATABASE_PATH.trim()) {
      missing.push('DATABASE_PATH');
    }
  } else if (capability === 'storage') {
    if (!env.STORAGE_PATH.trim()) {
      missing.push('STORAGE_PATH');
    }
  } else if (capability === 'ai') {
    if (!env.GEMINI_API_KEY.trim()) missing.push('GEMINI_API_KEY');
    if (!env.GEMINI_MODEL.trim()) missing.push('GEMINI_MODEL');
  } else if (capability === 'youtube_oauth') {
    if (!env.GOOGLE_CLIENT_ID.trim()) missing.push('GOOGLE_CLIENT_ID');
    if (!env.GOOGLE_CLIENT_SECRET.trim()) missing.push('GOOGLE_CLIENT_SECRET');
    if (!isValidHttpUrl(env.GOOGLE_OAUTH_REDIRECT_URI)) {
      invalid.push('GOOGLE_OAUTH_REDIRECT_URI must be a valid redirect URL.');
    }
    if (!env.TOKEN_ENCRYPTION_KEY.trim()) {
      missing.push('TOKEN_ENCRYPTION_KEY');
    } else if (!isValid32ByteSecret(env.TOKEN_ENCRYPTION_KEY)) {
      invalid.push('TOKEN_ENCRYPTION_KEY must be a 32-byte hex (64 chars) or base64 secret.');
    }
  } else {
    throw new Error(`Unknown capability check: ${capability}`);
  }

  const valid = missing.length === 0 && invalid.length === 0;
  const parts = [];
  if (missing.length > 0) parts.push(`Missing environment variable(s): ${missing.join(', ')}.`);
  if (invalid.length > 0) parts.push(invalid.join(' '));

  return {
    valid,
    missing,
    invalid,
    message: valid ? 'Configured' : parts.join(' '),
  };
}

/**
 * Returns non-secret readiness flags for each integration and phase.
 * Safe to pass to server components or authenticated status routes (never returns secrets).
 */
export function getIntegrationReadiness(rawEnv = process.env) {
  const env = getServerEnv(rawEnv);
  const authBoundary = getAuthBoundaryState(rawEnv);
  const databaseCheck = validateCapabilityEnv('database', rawEnv);
  const storageCheck = validateCapabilityEnv('storage', rawEnv);
  const aiCheck = validateCapabilityEnv('ai', rawEnv);
  const youtubeCheck = validateCapabilityEnv('youtube_oauth', rawEnv);

  const imageProviderConfigured =
    env.IMAGE_PROVIDER.trim().toLowerCase() !== 'none' &&
    env.IMAGE_PROVIDER.trim().length > 0;

  return {
    phase1: {
      authConfigured: authBoundary.configured,
      mode: authBoundary.mode,
    },
    database: {
      configured: databaseCheck.valid,
    },
    storage: {
      configured: storageCheck.valid,
    },
    ai: {
      configured: aiCheck.valid,
      provider: env.AI_PROVIDER,
      model: env.GEMINI_MODEL,
    },
    image: {
      configured: imageProviderConfigured,
      provider: env.IMAGE_PROVIDER,
    },
    youtube: {
      oauthConfigured: youtubeCheck.valid,
      apiKeyConfigured: env.YOUTUBE_API_KEY.trim().length > 0,
      scopes: [
        'https://www.googleapis.com/auth/youtube.readonly',
        'https://www.googleapis.com/auth/youtube.upload',
      ],
    },
    defaults: {
      studioName: env.STUDIO_NAME,
      timezone: env.DEFAULT_TIMEZONE,
      maxVideoSizeMb: env.MAX_VIDEO_SIZE_MB,
    },
  };
}
