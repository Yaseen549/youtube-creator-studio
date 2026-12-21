import { describe, expect, it } from 'vitest';
import { getIntegrationReadiness, validateCapabilityEnv } from '@/lib/env';
import { DEFAULT_APP_SETTINGS, NAV_ITEMS, STUDIO_DEFAULTS } from '@/lib/constants';

describe('Open-source defaults & environment readiness', () => {
  it('uses neutral open-source defaults without personal coupling', () => {
    expect(DEFAULT_APP_SETTINGS.defaultPrivacy).toBe('private');
    expect(DEFAULT_APP_SETTINGS.defaultTimezone).toBe('UTC');
    expect(DEFAULT_APP_SETTINGS.imageProvider).toBe('none');
    expect(STUDIO_DEFAULTS.name).toBe('Creator Studio');
  });

  it('exposes all 8 primary pages in navigation', () => {
    expect(NAV_ITEMS.map((item) => item.href)).toEqual([
      '/',
      '/create',
      '/library',
      '/publish',
      '/drafts',
      '/history',
      '/integrations',
      '/settings',
    ]);
  });

  it('enables SQLite database and local storage out of the box without Gemini or YouTube keys', () => {
    const readiness = getIntegrationReadiness({});
    expect(readiness.database.configured).toBe(true);
    expect(readiness.storage.configured).toBe(true);
    expect(readiness.ai.configured).toBe(false);
    expect(readiness.youtube.oauthConfigured).toBe(false);
    expect(readiness.image.configured).toBe(false);
  });

  it('never treats YOUTUBE_API_KEY as YouTube OAuth upload authorization', () => {
    const readiness = getIntegrationReadiness({
      YOUTUBE_API_KEY: 'public-read-only-key-only',
    });
    expect(readiness.youtube.apiKeyConfigured).toBe(true);
    expect(readiness.youtube.oauthConfigured).toBe(false);
    expect(readiness.youtube.scopes).toEqual([
      'https://www.googleapis.com/auth/youtube.readonly',
      'https://www.googleapis.com/auth/youtube.upload',
    ]);
  });

  it('validates capability env vars with clear messages without leaking secrets', () => {
    expect(validateCapabilityEnv('database', {}).valid).toBe(true);
    expect(validateCapabilityEnv('storage', {}).valid).toBe(true);

    const badSecretValue = 'super-secret-do-not-leak';
    const shortAuth = validateCapabilityEnv('auth', {
      OWNER_ACCESS_PASSWORD: 'owner-pass-value',
      OWNER_SESSION_SECRET: badSecretValue,
    });
    expect(shortAuth.valid).toBe(false);
    expect(shortAuth.message).toContain('OWNER_SESSION_SECRET');
    expect(shortAuth.message).not.toContain(badSecretValue);
    expect(shortAuth.message).not.toContain('owner-pass-value');

    const oauthValid = validateCapabilityEnv('youtube_oauth', {
      GOOGLE_CLIENT_ID: 'client-id',
      GOOGLE_CLIENT_SECRET: 'client-secret',
      GOOGLE_OAUTH_REDIRECT_URI: 'http://localhost:3000/api/youtube/oauth/callback',
      TOKEN_ENCRYPTION_KEY: '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef',
    });
    expect(oauthValid.valid).toBe(true);
  });
});
