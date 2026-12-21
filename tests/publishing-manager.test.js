import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/constants';
import { closeDatabase, getDatabase, withTransaction } from '@/lib/db/database';
import { validatePublishInput, zonedDateTimeToUtcIso } from '@/lib/validation/publishRules';
import { createSessionToken } from '@/services/security/session';
import { encryptSecret as encryptAesGcm } from '@/services/security/encryption';
import { storeUploadedVideo } from '@/services/storage/videoStorage';
import { storeAssetBuffer } from '@/services/storage/assetStorage';
import {
  completeYouTubeOAuthCallback,
  createYouTubeOAuthStart,
  YOUTUBE_PHASE5_SCOPES,
  YOUTUBE_PUBLISHING_SCOPES,
} from '@/services/youtube/oauthService';
import { getYouTubeConnectionStatus } from '@/services/youtube/channelService';
import {
  listPublishingHistory,
  retryPublishingJob,
  startOrResumePublishJob,
} from '@/services/youtube/publishingService';
import { POST as publishRoute } from '@/app/api/publish/route';
import { GET as historyRoute } from '@/app/api/publish/history/route';
import { GET as jobRoute } from '@/app/api/publish/jobs/[id]/route';
import { POST as retryRoute } from '@/app/api/publish/jobs/[id]/retry/route';

const ORIGINAL_ENV = { ...process.env };

function makeMp4Buffer(byteLength = 4096) {
  const buf = Buffer.alloc(byteLength, 0xaa);
  buf.writeUInt32BE(24, 0);
  buf.write('ftyp', 4, 'ascii');
  buf.write('isom', 8, 'ascii');
  return buf;
}

function makeJpegBuffer() {
  return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]);
}

function createMockFetch(handler) {
  return async (url, init) => handler(String(url), init || {});
}

function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

describe('Phase 6 YouTube Publishing Manager', () => {
  const sessionSecret = crypto.randomBytes(32).toString('hex');
  const encryptionKey = crypto.randomBytes(32).toString('hex');
  let tempDir;

  beforeEach(async () => {
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cs-phase6-'));
    process.env.DATABASE_PATH = path.join(tempDir, 'data', 'studio.db');
    process.env.STORAGE_PATH = path.join(tempDir, 'storage');
    process.env.NODE_ENV = 'test';
    process.env.APP_BASE_URL = 'http://localhost:3000';
    process.env.OWNER_ACCESS_PASSWORD = 'phase6-owner-password';
    process.env.OWNER_SESSION_SECRET = sessionSecret;
    process.env.TOKEN_ENCRYPTION_KEY = encryptionKey;
    process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';
    process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
    process.env.GOOGLE_OAUTH_REDIRECT_URI =
      'http://localhost:3000/api/youtube/oauth/callback';
    // Use 1 KiB chunks in tests so small 4 KiB MP4 exercises multi-chunk 308 streaming
    process.env.YOUTUBE_UPLOAD_CHUNK_BYTES = '1024';
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    closeDatabase(process.env.DATABASE_PATH);
    process.env = { ...ORIGINAL_ENV };
    await fsp.rm(tempDir, { recursive: true, force: true });
  });

  async function seedProjectWithVideoAndThumbnail({ withThumb = true } = {}) {
    const storedVideo = await storeUploadedVideo({
      buffer: makeMp4Buffer(4096),
      originalFilename: 'quantum_short.mp4',
      storageRoot: process.env.STORAGE_PATH,
    });

    const projectId = crypto.randomUUID();
    const videoId = crypto.randomUUID();
    let assetId = null;

    let storedThumb = null;
    if (withThumb) {
      storedThumb = await storeAssetBuffer({
        buffer: makeJpegBuffer(),
        mimeType: 'image/jpeg',
        storageRoot: process.env.STORAGE_PATH,
      });
      assetId = crypto.randomUUID();
    }

    withTransaction((tx) => {
      tx.prepare(
        "INSERT INTO projects (id, title, status, video_format) VALUES (?, 'Quantum Physics Short', 'Ready', 'shorts')"
      ).run(projectId);

      tx.prepare(
        `INSERT INTO videos (
           id, project_id, original_filename, stored_filename, storage_path,
           mime_type, file_size_bytes, sha256_checksum, is_valid
         ) VALUES (?, ?, ?, ?, ?, 'video/mp4', ?, ?, 1)`
      ).run(
        videoId,
        projectId,
        'quantum_short.mp4',
        storedVideo.storedFilename,
        storedVideo.storagePath,
        storedVideo.fileSizeBytes,
        storedVideo.sha256Checksum
      );

      if (assetId && storedThumb) {
        tx.prepare(
          `INSERT INTO assets (
             id, project_id, asset_type, source_type, original_filename,
             stored_filename, storage_path, mime_type, file_size_bytes,
             width, height, is_valid, is_active
           ) VALUES (?, ?, 'thumbnail', 'uploaded', 'cover.jpg', ?, ?, 'image/jpeg', ?, 1280, 720, 1, 1)`
        ).run(
          assetId,
          projectId,
          storedThumb.storedFilename,
          storedThumb.storagePath,
          storedThumb.fileSizeBytes
        );
      }
    }, process.env.DATABASE_PATH);

    return { projectId, videoId, assetId };
  }

  function seedYouTubeConnection(scopes = YOUTUBE_PUBLISHING_SCOPES) {
    const encrypted = encryptAesGcm('1//mock-refresh-phase6', encryptionKey);
    const connId = crypto.randomUUID();
    const db = getDatabase(process.env.DATABASE_PATH);
    db.prepare(
      `INSERT INTO youtube_connections (
         id, channel_id, channel_title, channel_handle, granted_scopes,
         encrypted_refresh_token, encryption_iv, encryption_tag, status
       ) VALUES (?, 'UC_PHASE6_CH', 'Creator Channel', '@creator', ?, ?, ?, ?, 'connected')`
    ).run(
      connId,
      JSON.stringify(scopes),
      encrypted.ciphertext,
      encrypted.iv,
      encrypted.tag
    );
    return connId;
  }

  it('validates publishing metadata, visibility, and future scheduled timestamps cleanly', () => {
    const now = new Date('2026-12-21T12:00:00.000Z');

    // Valid immediate Private upload with hashtags appended & tags normalized
    const okNow = validatePublishInput(
      {
        projectId: 'proj-1',
        publishMode: 'now',
        title: 'How Black Holes Evaporate',
        description: 'Quick explainer on Hawking radiation.',
        hashtags: ['#Shorts', 'Physics'],
        tags: ['black holes', '#hawking', 'physics'],
        categoryId: '28',
        privacyStatus: 'private',
        madeForKids: false,
      },
      { now }
    );
    expect(okNow.valid).toBe(true);
    expect(okNow.value.description).toContain('#Shorts #Physics');
    expect(okNow.value.tags).toEqual(['black holes', 'hawking', 'physics']);

    // Empty title & excessive tags fail clearly
    const badMeta = validatePublishInput(
      {
        projectId: 'proj-1',
        title: '',
        tags: ['a'.repeat(501)],
      },
      { now }
    );
    expect(badMeta.valid).toBe(false);
    expect(badMeta.errors.length).toBeGreaterThanOrEqual(2);

    // Scheduling requires strictly future timestamp AND private privacy
    const pastSchedule = validatePublishInput(
      {
        projectId: 'proj-1',
        publishMode: 'schedule',
        title: 'Scheduled Video',
        privacyStatus: 'private',
        scheduleDate: '2026-12-21',
        scheduleTime: '11:30',
        scheduledTimezone: 'UTC',
      },
      { now }
    );
    expect(pastSchedule.valid).toBe(false);

    const publicSchedule = validatePublishInput(
      {
        projectId: 'proj-1',
        publishMode: 'schedule',
        title: 'Scheduled Video',
        privacyStatus: 'public',
        scheduleDate: '2026-12-25',
        scheduleTime: '14:00',
        scheduledTimezone: 'UTC',
      },
      { now }
    );
    expect(publicSchedule.valid).toBe(false);

    const validSchedule = validatePublishInput(
      {
        projectId: 'proj-1',
        publishMode: 'schedule',
        title: 'Scheduled Video',
        privacyStatus: 'private',
        scheduleDate: '2026-12-25',
        scheduleTime: '19:30',
        scheduledTimezone: 'Asia/Kolkata',
      },
      { now }
    );
    expect(validSchedule.valid).toBe(true);
    expect(validSchedule.value.scheduledPublishAt).toBe(
      zonedDateTimeToUtcIso('2026-12-25', '19:30', 'Asia/Kolkata')
    );
    expect(validSchedule.value.scheduledPublishAt).toBe('2026-12-25T14:00:00.000Z');
  });

  it('requires upload permission upgrade for Phase 5 read-only connections and upgrades cleanly on reauth', async () => {
    const { projectId } = await seedProjectWithVideoAndThumbnail({ withThumb: false });
    seedYouTubeConnection(YOUTUBE_PHASE5_SCOPES);

    const initialStatus = await getYouTubeConnectionStatus({ verifyLive: false });
    expect(initialStatus.connected).toBe(true);
    expect(initialStatus.hasUploadPermission).toBe(false);

    await expect(
      startOrResumePublishJob({
        input: {
          projectId,
          title: 'Test Upload',
          privacyStatus: 'private',
        },
      })
    ).rejects.toMatchObject({
      code: 'YOUTUBE_PERMISSION_UPGRADE_REQUIRED',
      status: 403,
    });

    // Reauthorize via OAuth callback with upgraded scopes while preserving existing channel row
    const { authUrl, stateCookieValue } = createYouTubeOAuthStart();
    const state = new URL(authUrl).searchParams.get('state');

    await completeYouTubeOAuthCallback({
      code: 'upgrade-code',
      state,
      stateCookieValue,
      fetchImpl: createMockFetch(async (url) => {
        if (url.startsWith('https://oauth2.googleapis.com/token')) {
          return jsonResponse({
            access_token: 'upgraded-access',
            refresh_token: '1//upgraded-refresh',
            scope:
              'https://www.googleapis.com/auth/youtube.readonly https://www.googleapis.com/auth/youtube.upload',
          });
        }
        return jsonResponse({
          items: [
            {
              id: 'UC_PHASE6_CH',
              snippet: { title: 'Creator Channel', customUrl: '@creator' },
              statistics: { subscriberCount: '1200', videoCount: '10' },
            },
          ],
        });
      }),
    });

    const upgradedStatus = await getYouTubeConnectionStatus({ verifyLive: false });
    expect(upgradedStatus.connected).toBe(true);
    expect(upgradedStatus.hasUploadPermission).toBe(true);
  });

  it('streams chunks via resumable upload, confirms processing & thumbnail upload, and records history', async () => {
    const { projectId, assetId } = await seedProjectWithVideoAndThumbnail({
      withThumb: true,
    });
    seedYouTubeConnection(YOUTUBE_PUBLISHING_SCOPES);

    const chunkRanges = [];
    let thumbnailCalled = false;

    const mockFetch = createMockFetch(async (url, init) => {
      if (url.startsWith('https://oauth2.googleapis.com/token')) {
        return jsonResponse({ access_token: 'publish-token' });
      }
      if (url.startsWith('https://www.googleapis.com/upload/youtube/v3/videos')) {
        const body = JSON.parse(init.body);
        expect(body.snippet.title).toBe('Quantum Physics Short');
        expect(body.status.privacyStatus).toBe('private');
        return new Response('', {
          status: 200,
          headers: {
            Location: 'https://upload.example.com/resumable/session-1',
          },
        });
      }
      if (url === 'https://upload.example.com/resumable/session-1') {
        const range = init.headers['Content-Range'];
        chunkRanges.push(range);
        if (chunkRanges.length < 4) {
          const endByte = chunkRanges.length * 1024 - 1;
          return new Response('', {
            status: 308,
            headers: { Range: `bytes=0-${endByte}` },
          });
        }
        return jsonResponse({ id: 'yt_vid_001' }, 200);
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/videos?')) {
        return jsonResponse({
          items: [
            {
              id: 'yt_vid_001',
              processingDetails: { processingStatus: 'succeeded' },
              status: { uploadStatus: 'processed', privacyStatus: 'private' },
            },
          ],
        });
      }
      if (url.startsWith('https://www.googleapis.com/upload/youtube/v3/thumbnails/set')) {
        thumbnailCalled = true;
        expect(url).toContain('videoId=yt_vid_001');
        expect(init.headers['Content-Type']).toBe('image/jpeg');
        return jsonResponse({ items: [{}] }, 200);
      }
      throw new Error(`Unexpected fetch URL: ${url}`);
    });

    const job = await startOrResumePublishJob({
      input: {
        projectId,
        publishMode: 'now',
        title: 'Quantum Physics Short',
        description: 'Explaining quantum tunneling.',
        hashtags: ['#Shorts', '#Physics'],
        tags: ['quantum', 'physics'],
        categoryId: '28',
        privacyStatus: 'private',
        madeForKids: false,
        thumbnailAssetId: assetId,
      },
      sync: true,
      fetchImpl: mockFetch,
    });

    expect(chunkRanges).toEqual([
      'bytes 0-1023/4096',
      'bytes 1024-2047/4096',
      'bytes 2048-3071/4096',
      'bytes 3072-4095/4096',
    ]);
    expect(thumbnailCalled).toBe(true);
    expect(job.status).toBe('Published');
    expect(job.historyStatus).toBe('Published');
    expect(job.progressPercent).toBe(100);
    expect(job.youtubeVideoId).toBe('yt_vid_001');
    expect(job.youtubeUrl).toBe('https://www.youtube.com/watch?v=yt_vid_001');
    expect(job.thumbnailStatus).toBe('uploaded');
    expect(job.completedAt).toBeTruthy();

    const history = listPublishingHistory({ status: 'Published' });
    expect(history).toHaveLength(1);
    expect(history[0].youtubeVideoId).toBe('yt_vid_001');
    expect(history[0].thumbnailStatus).toBe('uploaded');
  });

  it('resumes interrupted uploads from confirmed byte offset without creating duplicate videos', async () => {
    const { projectId } = await seedProjectWithVideoAndThumbnail({ withThumb: false });
    seedYouTubeConnection(YOUTUBE_PUBLISHING_SCOPES);

    let initCalls = 0;
    const rangesUploaded = [];

    const interruptedFetch = createMockFetch(async (url, init) => {
      if (url.startsWith('https://oauth2.googleapis.com/token')) {
        return jsonResponse({ access_token: 'tok-resume' });
      }
      if (url.startsWith('https://www.googleapis.com/upload/youtube/v3/videos')) {
        initCalls += 1;
        return new Response('', {
          status: 200,
          headers: { Location: 'https://upload.example.com/resumable/session-resume' },
        });
      }
      if (url === 'https://upload.example.com/resumable/session-resume') {
        const range = init.headers['Content-Range'];
        rangesUploaded.push(range);
        if (range === 'bytes 0-1023/4096') {
          return new Response('', { status: 308, headers: { Range: 'bytes=0-1023' } });
        }
        // Drop network on chunk 2
        throw new Error('ECONNRESET');
      }
      throw new Error(`Unexpected URL ${url}`);
    });

    const failedJob = await startOrResumePublishJob({
      input: { projectId, title: 'Resumable Test', privacyStatus: 'private' },
      sync: true,
      fetchImpl: interruptedFetch,
    });

    expect(failedJob.status).toBe('Failed');
    expect(failedJob.bytesUploaded).toBe(1024);
    expect(failedJob.progressPercent).toBe(25);
    expect(failedJob.canRetry).toBe(true);
    expect(initCalls).toBe(1);

    // Retry resumes from server-confirmed byte 1024 WITHOUT calling upload init again!
    const resumedRanges = [];
    const resumeFetch = createMockFetch(async (url, init) => {
      if (url.startsWith('https://oauth2.googleapis.com/token')) {
        return jsonResponse({ access_token: 'tok-resume-2' });
      }
      if (url.startsWith('https://www.googleapis.com/upload/youtube/v3/videos')) {
        initCalls += 1;
        throw new Error('Should NOT re-initiate upload session!');
      }
      if (url === 'https://upload.example.com/resumable/session-resume') {
        const range = init.headers['Content-Range'];
        resumedRanges.push(range);
        if (range === 'bytes */4096') {
          return new Response('', { status: 308, headers: { Range: 'bytes=0-1023' } });
        }
        if (range === 'bytes 1024-2047/4096') {
          return new Response('', { status: 308, headers: { Range: 'bytes=0-2047' } });
        }
        if (range === 'bytes 2048-3071/4096') {
          return new Response('', { status: 308, headers: { Range: 'bytes=0-3071' } });
        }
        return jsonResponse({ id: 'yt_resumed_vid' }, 200);
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/videos?')) {
        return jsonResponse({
          items: [
            {
              id: 'yt_resumed_vid',
              processingDetails: { processingStatus: 'succeeded' },
              status: { uploadStatus: 'processed', privacyStatus: 'private' },
            },
          ],
        });
      }
      throw new Error(`Unexpected resume URL ${url}`);
    });

    const completedJob = await retryPublishingJob(failedJob.id, {
      sync: true,
      fetchImpl: resumeFetch,
    });

    expect(initCalls).toBe(1);
    expect(resumedRanges).toEqual([
      'bytes */4096',
      'bytes 1024-2047/4096',
      'bytes 2048-3071/4096',
      'bytes 3072-4095/4096',
    ]);
    expect(completedJob.status).toBe('Published');
    expect(completedJob.youtubeVideoId).toBe('yt_resumed_vid');
  });

  it('handles thumbnail upload failure separately and retries ONLY thumbnails.set without re-uploading video', async () => {
    const { projectId, assetId } = await seedProjectWithVideoAndThumbnail({
      withThumb: true,
    });
    seedYouTubeConnection(YOUTUBE_PUBLISHING_SCOPES);

    let videoUploadCalls = 0;

    const thumbFailFetch = createMockFetch(async (url) => {
      if (url.startsWith('https://oauth2.googleapis.com/token')) {
        return jsonResponse({ access_token: 'tok-thumb' });
      }
      if (url.startsWith('https://www.googleapis.com/upload/youtube/v3/videos')) {
        videoUploadCalls += 1;
        return new Response('', {
          status: 200,
          headers: { Location: 'https://upload.example.com/resumable/thumb-fail' },
        });
      }
      if (url === 'https://upload.example.com/resumable/thumb-fail') {
        return jsonResponse({ id: 'yt_thumb_vid' }, 200);
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/videos?')) {
        return jsonResponse({
          items: [
            {
              id: 'yt_thumb_vid',
              processingDetails: { processingStatus: 'succeeded' },
              status: { uploadStatus: 'processed' },
            },
          ],
        });
      }
      if (url.startsWith('https://www.googleapis.com/upload/youtube/v3/thumbnails/set')) {
        return jsonResponse({ error: { message: 'Thumbnail error' } }, 500);
      }
      throw new Error(`Unexpected URL ${url}`);
    });

    const jobAfterFail = await startOrResumePublishJob({
      input: {
        projectId,
        title: 'Thumb Retry Video',
        privacyStatus: 'private',
        thumbnailAssetId: assetId,
      },
      sync: true,
      fetchImpl: thumbFailFetch,
    });

    expect(videoUploadCalls).toBe(1);
    expect(jobAfterFail.status).toBe('Failed');
    expect(jobAfterFail.thumbnailStatus).toBe('failed');
    expect(jobAfterFail.youtubeVideoId).toBe('yt_thumb_vid');
    expect(jobAfterFail.canRetry).toBe(true);

    // Retry ONLY calls thumbnails.set; video upload is NOT called again
    let retryThumbCalls = 0;
    const thumbSuccessFetch = createMockFetch(async (url) => {
      if (url.startsWith('https://oauth2.googleapis.com/token')) {
        return jsonResponse({ access_token: 'tok-thumb-2' });
      }
      if (url.startsWith('https://www.googleapis.com/upload/youtube/v3/videos')) {
        videoUploadCalls += 1;
        throw new Error('Must NOT re-upload video!');
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/videos?')) {
        return jsonResponse({
          items: [
            {
              id: 'yt_thumb_vid',
              processingDetails: { processingStatus: 'succeeded' },
              status: { uploadStatus: 'processed' },
            },
          ],
        });
      }
      if (url.startsWith('https://www.googleapis.com/upload/youtube/v3/thumbnails/set')) {
        retryThumbCalls += 1;
        return jsonResponse({ items: [{}] }, 200);
      }
      throw new Error(`Unexpected retry URL ${url}`);
    });

    const retried = await retryPublishingJob(jobAfterFail.id, {
      sync: true,
      fetchImpl: thumbSuccessFetch,
    });

    expect(videoUploadCalls).toBe(1);
    expect(retryThumbCalls).toBe(1);
    expect(retried.status).toBe('Published');
    expect(retried.thumbnailStatus).toBe('uploaded');
  });

  it('tracks Processing truthfully, supports scheduled status confirmation, and enforces auth & CSRF on routes', async () => {
    const { projectId } = await seedProjectWithVideoAndThumbnail({ withThumb: false });
    seedYouTubeConnection(YOUTUBE_PUBLISHING_SCOPES);

    // Unauthenticated API calls blocked cleanly
    const pub401 = await publishRoute(
      new NextRequest('http://localhost:3000/api/publish', {
        method: 'POST',
        headers: { host: 'localhost:3000', origin: 'http://localhost:3000' },
        body: JSON.stringify({}),
      })
    );
    expect(pub401.status).toBe(401);

    const hist401 = await historyRoute(
      new NextRequest('http://localhost:3000/api/publish/history')
    );
    expect(hist401.status).toBe(401);

    const job401 = await jobRoute(
      new NextRequest('http://localhost:3000/api/publish/jobs/nonexistent'),
      { params: Promise.resolve({ id: 'nonexistent' }) }
    );
    expect(job401.status).toBe(401);

    const retry401 = await retryRoute(
      new NextRequest('http://localhost:3000/api/publish/jobs/nonexistent/retry', {
        method: 'POST',
        headers: { host: 'localhost:3000', origin: 'http://localhost:3000' },
      }),
      { params: Promise.resolve({ id: 'nonexistent' }) }
    );
    expect(retry401.status).toBe(401);

    // CSRF mismatch rejected
    const token = await createSessionToken(sessionSecret);
    const csrf403 = await publishRoute(
      new NextRequest('http://localhost:3000/api/publish', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'https://attacker.example',
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
        },
        body: JSON.stringify({}),
      })
    );
    expect(csrf403.status).toBe(403);

    // Future scheduled video stays Processing until YouTube confirms processed + publishAt
    let processingPhase = 0;
    vi.stubGlobal(
      'fetch',
      createMockFetch(async (url) => {
        if (url.startsWith('https://oauth2.googleapis.com/token')) {
          return jsonResponse({ access_token: 'sched-tok' });
        }
        if (url.startsWith('https://www.googleapis.com/upload/youtube/v3/videos')) {
          return new Response('', {
            status: 200,
            headers: { Location: 'https://upload.example.com/resumable/sched-1' },
          });
        }
        if (url === 'https://upload.example.com/resumable/sched-1') {
          return jsonResponse({ id: 'yt_sched_01' }, 200);
        }
        if (url.startsWith('https://www.googleapis.com/youtube/v3/videos?')) {
          processingPhase += 1;
          if (processingPhase <= 3) {
            return jsonResponse({
              items: [
                {
                  id: 'yt_sched_01',
                  processingDetails: { processingStatus: 'processing' },
                  status: { uploadStatus: 'uploaded', privacyStatus: 'private' },
                },
              ],
            });
          }
          return jsonResponse({
            items: [
              {
                id: 'yt_sched_01',
                processingDetails: { processingStatus: 'succeeded' },
                status: {
                  uploadStatus: 'processed',
                  privacyStatus: 'private',
                  publishAt: '2026-12-25T14:00:00.000Z',
                },
              },
            ],
          });
        }
        throw new Error(`Unexpected fetch URL ${url}`);
      })
    );

    const startRes = await publishRoute(
      new NextRequest('http://localhost:3000/api/publish', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          projectId,
          publishMode: 'schedule',
          title: 'Future Scheduled Short',
          privacyStatus: 'private',
          scheduleDate: '2026-12-25',
          scheduleTime: '14:00',
          scheduledTimezone: 'UTC',
          sync: true,
        }),
      })
    );

    expect(startRes.status).toBe(200);
    const startJson = await startRes.json();
    expect(startJson.data.job.status).toBe('Processing');
    expect(startJson.data.job.historyStatus).toBe('Processing');

    // Refresh polls videos.list -> confirms succeeded + publishAt -> transitions history to Scheduled!
    const refreshRes = await jobRoute(
      new NextRequest(
        `http://localhost:3000/api/publish/jobs/${startJson.data.job.id}?refresh=1`,
        {
          headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
        }
      ),
      { params: Promise.resolve({ id: startJson.data.job.id }) }
    );
    expect(refreshRes.status).toBe(200);
    const refreshJson = await refreshRes.json();
    expect(refreshJson.data.job.status).toBe('Published');
    expect(refreshJson.data.job.historyStatus).toBe('Scheduled');
    expect(refreshJson.data.job.youtubeVideoId).toBe('yt_sched_01');

    // History route returns Scheduled record
    const histRes = await historyRoute(
      new NextRequest('http://localhost:3000/api/publish/history?status=Scheduled', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
      })
    );
    expect(histRes.status).toBe(200);
    const histJson = await histRes.json();
    expect(histJson.data.items).toHaveLength(1);
    expect(histJson.data.items[0].uploadStatus).toBe('Scheduled');
  });
});
