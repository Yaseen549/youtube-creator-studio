import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/constants';
import { closeDatabase, getDatabase } from '@/lib/db/database';
import {
  AiProviderError,
  createGeminiProvider,
  getCandidateGeminiModels,
} from '@/services/ai/geminiProvider';
import * as aiProviderModule from '@/services/ai/provider';
import { encryptSecret } from '@/services/security/encryption';
import { createSessionToken } from '@/services/security/session';
import {
  cleanupDirectTempSession,
  DirectTempStorageError,
  getDirectTempSession,
  storeDirectTempThumbnail,
  storeDirectTempVideo,
} from '@/services/storage/directTempStorage';
import { YOUTUBE_PUBLISHING_SCOPES } from '@/services/youtube/oauthService';
import {
  listPublishingHistory,
  retryPublishingJob,
  startDirectPublishJob,
} from '@/services/youtube/publishingService';
import { POST as directAnalyzeRoute } from '@/app/api/publish/direct/analyze/route';
import { POST as directPublishRoute } from '@/app/api/publish/direct/publish/route';
import { DELETE as directCleanupRoute } from '@/app/api/publish/direct/[sessionId]/route';

const ORIGINAL_ENV = { ...process.env };

function makeMp4Buffer(byteLength = 4096) {
  const buf = Buffer.alloc(byteLength, 0xbb);
  buf.writeUInt32BE(24, 0);
  buf.write('ftyp', 4, 'ascii');
  buf.write('isom', 8, 'ascii');
  return buf;
}

function makeWebmBuffer(byteLength = 2048) {
  const buf = Buffer.alloc(byteLength, 0x11);
  buf[0] = 0x1a;
  buf[1] = 0x45;
  buf[2] = 0xdf;
  buf[3] = 0xa3;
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

describe('One-Click Direct AI YouTube Publishing', () => {
  const sessionSecret = crypto.randomBytes(32).toString('hex');
  const encryptionKey = crypto.randomBytes(32).toString('hex');
  let tempDir;

  beforeEach(async () => {
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cs-direct-pub-'));
    process.env.DATABASE_PATH = path.join(tempDir, 'data', 'studio.db');
    process.env.STORAGE_PATH = path.join(tempDir, 'storage');
    process.env.NODE_ENV = 'test';
    process.env.APP_BASE_URL = 'http://localhost:3000';
    process.env.OWNER_ACCESS_PASSWORD = 'direct-owner-password';
    process.env.OWNER_SESSION_SECRET = sessionSecret;
    process.env.TOKEN_ENCRYPTION_KEY = encryptionKey;
    process.env.GOOGLE_CLIENT_ID = 'test-client.apps.googleusercontent.com';
    process.env.GOOGLE_CLIENT_SECRET = 'test-client-secret';
    process.env.GOOGLE_OAUTH_REDIRECT_URI =
      'http://localhost:3000/api/youtube/oauth/callback';
    process.env.GEMINI_API_KEY = 'mock-gemini-key-for-tests';
    process.env.GEMINI_MODEL = 'gemini-2.5-flash';
    process.env.YOUTUBE_UPLOAD_CHUNK_BYTES = '1024';
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    closeDatabase(process.env.DATABASE_PATH);
    process.env = { ...ORIGINAL_ENV };
    await fsp.rm(tempDir, { recursive: true, force: true });
  });

  function seedYouTubeConnection() {
    const encrypted = encryptSecret('1//direct-refresh-token', encryptionKey);
    const connId = crypto.randomUUID();
    const db = getDatabase(process.env.DATABASE_PATH);
    db.prepare(
      `INSERT INTO youtube_connections (
         id, channel_id, channel_title, channel_handle, granted_scopes,
         encrypted_refresh_token, encryption_iv, encryption_tag, status
       ) VALUES (?, 'UC_DIRECT_CH', 'Direct Studio', '@direct', ?, ?, ?, ?, 'connected')`
    ).run(
      connId,
      JSON.stringify(YOUTUBE_PUBLISHING_SCOPES),
      encrypted.ciphertext,
      encrypted.iv,
      encrypted.tag
    );
    return connId;
  }

  it('stores and cleans up temporary direct video & thumbnail files safely without touching library storage', async () => {
    const mp4Session = await storeDirectTempVideo({
      buffer: makeMp4Buffer(2048),
      originalFilename: 'quick_clip.mp4',
      mimeType: 'video/mp4',
      storageRoot: process.env.STORAGE_PATH,
    });
    expect(mp4Session.storagePath).toMatch(/^temp\/direct-/);
    expect(fs.existsSync(mp4Session.fullPath)).toBe(true);

    const webmSession = await storeDirectTempVideo({
      buffer: makeWebmBuffer(1024),
      originalFilename: 'screen_rec.webm',
      mimeType: 'video/webm',
      storageRoot: process.env.STORAGE_PATH,
    });
    expect(webmSession.mimeType).toBe('video/webm');
    await cleanupDirectTempSession(webmSession.sessionId, process.env.STORAGE_PATH);

    // Reject spoofed file renamed to .mp4
    await expect(
      storeDirectTempVideo({
        buffer: Buffer.from('not a real video file content'),
        originalFilename: 'fake.mp4',
        mimeType: 'video/mp4',
        storageRoot: process.env.STORAGE_PATH,
      })
    ).rejects.toBeInstanceOf(DirectTempStorageError);

    // Attach optional thumbnail
    const withThumb = await storeDirectTempThumbnail({
      sessionId: mp4Session.sessionId,
      buffer: makeJpegBuffer(),
      storageRoot: process.env.STORAGE_PATH,
    });
    expect(withThumb.thumbnailPath).toMatch(/^temp\/direct-.*-thumb\.jpg$/);
    expect(withThumb.thumbnailMimeType).toBe('image/jpeg');

    // Permanent videos/ folder must stay empty
    const videosDir = path.join(process.env.STORAGE_PATH, 'videos');
    const permanentVideos = fs.existsSync(videosDir) ? await fsp.readdir(videosDir) : [];
    expect(permanentVideos).toEqual([]);

    // Cleanup removes temp video, thumbnail, and manifest
    const removed = await cleanupDirectTempSession(
      mp4Session.sessionId,
      process.env.STORAGE_PATH
    );
    expect(removed).toBe(true);
    expect(
      await getDirectTempSession(mp4Session.sessionId, process.env.STORAGE_PATH)
    ).toBeNull();
  });

  it('analyses actual video via Gemini Files API, polls until ACTIVE, normalizes metadata, and always deletes remote file', async () => {
    const stored = await storeDirectTempVideo({
      buffer: makeMp4Buffer(2048),
      originalFilename: 'physics_demo.mp4',
      mimeType: 'video/mp4',
      storageRoot: process.env.STORAGE_PATH,
    });

    const deletedNames = [];
    let pollCount = 0;

    const fakeClient = {
      files: {
        upload: vi.fn(async ({ file, config }) => {
          expect(file).toBe(stored.fullPath);
          expect(config.mimeType).toBe('video/mp4');
          return {
            name: 'files/gemini-temp-123',
            uri: 'https://generativelanguage.googleapis.com/v1beta/files/gemini-temp-123',
            mimeType: 'video/mp4',
            state: 'PROCESSING',
          };
        }),
        get: vi.fn(async ({ name }) => {
          pollCount += 1;
          expect(name).toBe('files/gemini-temp-123');
          return {
            name,
            uri: 'https://generativelanguage.googleapis.com/v1beta/files/gemini-temp-123',
            mimeType: 'video/mp4',
            state: 'ACTIVE',
          };
        }),
        delete: vi.fn(async ({ name }) => {
          deletedNames.push(name);
          return {};
        }),
      },
      models: {
        generateContent: vi.fn(async ({ contents }) => {
          expect(contents[0].fileData?.fileUri).toContain('gemini-temp-123');
          return {
            text: JSON.stringify({
              title: 'Why Ice Floats on Water',
              alternateTitles: [
                'Ice Is Weird: Here Is Why It Floats',
                'The Hydrogen Bond Trick That Saves Fish',
              ],
              description: 'Visual explanation showing hexagonal ice crystal spacing.',
              hashtags: ['Science', 'Physics'],
              tags: ['ice', 'water density', 'physics explainer'],
              categoryId: '28',
              categoryName: 'Science & Technology',
              madeForKids: false,
              audienceReason: 'General science audience explaining molecular bonds.',
              thumbnailText: 'WHY ICE FLOATS',
              thumbnailConcept: 'Split visual of liquid water molecules vs hexagonal ice lattice.',
              pinnedComment: 'What science fact surprised you most in school?',
              contentSummary: 'Animated diagram comparing dense liquid water against crystal ice.',
              needsVerification: '',
            }),
          };
        }),
      },
    };

    const provider = createGeminiProvider();
    const metadata = await provider.analyseVideoFileAndGenerateMetadata({
      filePath: stored.fullPath,
      mimeType: 'video/mp4',
      videoFormat: 'shorts',
      clientOverride: fakeClient,
      pollIntervalMs: 0,
    });

    expect(pollCount).toBe(1);
    expect(deletedNames).toEqual(['files/gemini-temp-123']);
    expect(metadata.title).toBe('Why Ice Floats on Water');
    expect(metadata.hashtags).toContain('#Shorts');
    expect(metadata.categoryId).toBe('28');
    expect(metadata.madeForKids).toBe(false);
    expect(metadata.contentSummary).toContain('crystal ice');
    expect(metadata.description).toContain('hexagonal');

    // Remote file must also be deleted even when Gemini marks processing FAILED
    const failingClient = {
      files: {
        upload: vi.fn(async () => ({
          name: 'files/gemini-fail-456',
          uri: 'https://example.com/fail',
          state: 'FAILED',
        })),
        delete: vi.fn(async ({ name }) => {
          deletedNames.push(name);
          return {};
        }),
      },
    };

    await expect(
      provider.analyseVideoFileAndGenerateMetadata({
        filePath: stored.fullPath,
        clientOverride: failingClient,
        pollIntervalMs: 0,
      })
    ).rejects.toMatchObject({ code: 'AI_VIDEO_PROCESSING_FAILED' });

    expect(deletedNames).toContain('files/gemini-fail-456');
  });

  it('publishes directly without creating library projects, uploads thumbnail, records history, and deletes temp files on success', async () => {
    seedYouTubeConnection();

    const stored = await storeDirectTempVideo({
      buffer: makeMp4Buffer(3072),
      originalFilename: 'direct_short.mp4',
      mimeType: 'video/mp4',
      storageRoot: process.env.STORAGE_PATH,
    });
    await storeDirectTempThumbnail({
      sessionId: stored.sessionId,
      buffer: makeJpegBuffer(),
      storageRoot: process.env.STORAGE_PATH,
    });

    const chunkRanges = [];
    let thumbUploaded = false;

    const mockFetch = createMockFetch(async (url, init) => {
      if (url.startsWith('https://oauth2.googleapis.com/token')) {
        return jsonResponse({ access_token: 'direct-tok' });
      }
      if (url.startsWith('https://www.googleapis.com/upload/youtube/v3/videos')) {
        return new Response('', {
          status: 200,
          headers: { Location: 'https://upload.example.com/resumable/direct-1' },
        });
      }
      if (url === 'https://upload.example.com/resumable/direct-1') {
        chunkRanges.push(init.headers['Content-Range']);
        if (chunkRanges.length < 3) {
          return new Response('', {
            status: 308,
            headers: { Range: `bytes=0-${chunkRanges.length * 1024 - 1}` },
          });
        }
        return jsonResponse({ id: 'yt_direct_001' }, 200);
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/videos?')) {
        return jsonResponse({
          items: [
            {
              id: 'yt_direct_001',
              processingDetails: { processingStatus: 'succeeded' },
              status: { uploadStatus: 'processed', privacyStatus: 'private' },
            },
          ],
        });
      }
      if (url.startsWith('https://www.googleapis.com/upload/youtube/v3/thumbnails/set')) {
        thumbUploaded = true;
        return jsonResponse({ items: [{}] }, 200);
      }
      throw new Error(`Unexpected URL ${url}`);
    });

    const job = await startDirectPublishJob({
      sessionId: stored.sessionId,
      input: {
        publishMode: 'now',
        title: 'Direct Publish Title',
        description: 'Direct description without library import.',
        hashtags: ['#Shorts', '#Tech'],
        tags: ['direct', 'youtube'],
        categoryId: '28',
        privacyStatus: 'private',
        madeForKids: false,
      },
      sync: true,
      fetchImpl: mockFetch,
    });

    expect(job.isDirect).toBe(true);
    expect(job.projectId).toBeNull();
    expect(job.status).toBe('Published');
    expect(job.youtubeVideoId).toBe('yt_direct_001');
    expect(job.thumbnailStatus).toBe('uploaded');
    expect(thumbUploaded).toBe(true);
    expect(chunkRanges).toEqual([
      'bytes 0-1023/3072',
      'bytes 1024-2047/3072',
      'bytes 2048-3071/3072',
    ]);

    // Zero library projects created!
    const db = getDatabase(process.env.DATABASE_PATH);
    expect(db.prepare('SELECT COUNT(*) AS c FROM projects').get().c).toBe(0);
    expect(db.prepare('SELECT COUNT(*) AS c FROM videos').get().c).toBe(0);

    // Appears cleanly in Publishing History
    const history = listPublishingHistory({ status: 'Published' });
    expect(history).toHaveLength(1);
    expect(history[0].isDirect).toBe(true);
    expect(history[0].projectId).toBeNull();
    expect(history[0].sourceFilename).toBe('direct_short.mp4');
    expect(history[0].youtubeVideoId).toBe('yt_direct_001');

    // Temp files automatically cleaned up after terminal completion
    expect(
      await getDirectTempSession(stored.sessionId, process.env.STORAGE_PATH)
    ).toBeNull();
  });

  it('retains temp file on interrupted direct upload so retry succeeds and then cleans up', async () => {
    seedYouTubeConnection();

    const stored = await storeDirectTempVideo({
      buffer: makeMp4Buffer(2048),
      originalFilename: 'retry_direct.mp4',
      mimeType: 'video/mp4',
      storageRoot: process.env.STORAGE_PATH,
    });

    const failingFetch = createMockFetch(async (url, init) => {
      if (url.startsWith('https://oauth2.googleapis.com/token')) {
        return jsonResponse({ access_token: 'tok-r1' });
      }
      if (url.startsWith('https://www.googleapis.com/upload/youtube/v3/videos')) {
        return new Response('', {
          status: 200,
          headers: { Location: 'https://upload.example.com/resumable/direct-retry' },
        });
      }
      if (url === 'https://upload.example.com/resumable/direct-retry') {
        if (init.headers['Content-Range'] === 'bytes 0-1023/2048') {
          return new Response('', { status: 308, headers: { Range: 'bytes=0-1023' } });
        }
        throw new Error('Network dropped');
      }
      throw new Error(`Unexpected ${url}`);
    });

    const failedJob = await startDirectPublishJob({
      sessionId: stored.sessionId,
      input: { title: 'Retry Direct', privacyStatus: 'private' },
      sync: true,
      fetchImpl: failingFetch,
    });

    expect(failedJob.status).toBe('Failed');
    expect(failedJob.bytesUploaded).toBe(1024);
    // Temp file MUST remain for retry
    expect(
      await getDirectTempSession(stored.sessionId, process.env.STORAGE_PATH)
    ).not.toBeNull();

    const retryFetch = createMockFetch(async (url, init) => {
      if (url.startsWith('https://oauth2.googleapis.com/token')) {
        return jsonResponse({ access_token: 'tok-r2' });
      }
      if (url === 'https://upload.example.com/resumable/direct-retry') {
        if (init.headers['Content-Range'] === 'bytes */2048') {
          return new Response('', { status: 308, headers: { Range: 'bytes=0-1023' } });
        }
        return jsonResponse({ id: 'yt_direct_retried' }, 200);
      }
      if (url.startsWith('https://www.googleapis.com/youtube/v3/videos?')) {
        return jsonResponse({
          items: [
            {
              id: 'yt_direct_retried',
              processingDetails: { processingStatus: 'succeeded' },
              status: { uploadStatus: 'processed', privacyStatus: 'private' },
            },
          ],
        });
      }
      throw new Error(`Unexpected retry ${url}`);
    });

    const done = await retryPublishingJob(failedJob.id, {
      sync: true,
      fetchImpl: retryFetch,
    });

    expect(done.status).toBe('Published');
    expect(done.youtubeVideoId).toBe('yt_direct_retried');
    // Now temp files MUST be deleted!
    expect(
      await getDirectTempSession(stored.sessionId, process.env.STORAGE_PATH)
    ).toBeNull();
  });

  it('enforces auth, CSRF, and handles DELETE cleanup on direct publishing API routes', async () => {
    const analyze401 = await directAnalyzeRoute(
      new NextRequest('http://localhost:3000/api/publish/direct/analyze', {
        method: 'POST',
        headers: { host: 'localhost:3000', origin: 'http://localhost:3000' },
      })
    );
    expect(analyze401.status).toBe(401);

    const publish401 = await directPublishRoute(
      new NextRequest('http://localhost:3000/api/publish/direct/publish', {
        method: 'POST',
        headers: { host: 'localhost:3000', origin: 'http://localhost:3000' },
      })
    );
    expect(publish401.status).toBe(401);

    const token = await createSessionToken(sessionSecret);
    const csrf403 = await directPublishRoute(
      new NextRequest('http://localhost:3000/api/publish/direct/publish', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'https://evil.example',
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
        },
      })
    );
    expect(csrf403.status).toBe(403);

    // Valid temp session cleanup via DELETE
    const stored = await storeDirectTempVideo({
      buffer: makeMp4Buffer(1024),
      originalFilename: 'cleanup.mp4',
      storageRoot: process.env.STORAGE_PATH,
    });

    const delRes = await directCleanupRoute(
      new NextRequest(
        `http://localhost:3000/api/publish/direct/${stored.sessionId}`,
        {
          method: 'DELETE',
          headers: {
            host: 'localhost:3000',
            origin: 'http://localhost:3000',
            cookie: `${SESSION_COOKIE_NAME}=${token}`,
          },
        }
      ),
      { params: Promise.resolve({ sessionId: stored.sessionId }) }
    );
    expect(delRes.status).toBe(200);
    expect((await delRes.json()).data.removed).toBe(true);
    expect(
      await getDirectTempSession(stored.sessionId, process.env.STORAGE_PATH)
    ).toBeNull();
  });

  it('streams multipart video uploads on /api/publish/direct/analyze (including >10MB, unsupported, and Gemini failures)', async () => {
    const token = await createSessionToken(sessionSecret);

    const spyProvider = vi
      .spyOn(aiProviderModule, 'getAiProvider')
      .mockReturnValue({
        analyseVideoFileAndGenerateMetadata: vi.fn(async ({ filePath, mimeType }) => {
          expect(fs.existsSync(filePath)).toBe(true);
          expect(mimeType).toBe('video/mp4');
          return {
            title: 'How Gravity Curves Light',
            alternateTitles: ['Einstein Was Right About Light'],
            description: 'Visual explanation of gravitational lensing.',
            hashtags: ['#Shorts', '#Space'],
            tags: ['gravity', 'lensing', 'space'],
            categoryId: '28',
            categoryName: 'Science & Technology',
            madeForKids: false,
            audienceReason: 'Science explainer.',
            thumbnailText: 'BENDING LIGHT',
            thumbnailConcept: 'Galaxy bending starlight.',
            pinnedComment: 'Have you seen real gravitational lensing photos?',
            contentSummary: 'Animation showing starlight curving around a massive galaxy.',
            needsVerification: '',
          };
        }),
      });

    // 1. Valid MP4 multipart upload
    const fdValid = new FormData();
    fdValid.append(
      'video',
      new File([makeMp4Buffer(4096)], 'gravity_short.mp4', { type: 'video/mp4' })
    );
    fdValid.append('durationSeconds', '32');
    fdValid.append('videoFormat', 'shorts');

    const resValid = await directAnalyzeRoute(
      new NextRequest('http://localhost:3000/api/publish/direct/analyze', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
        },
        body: fdValid,
      })
    );
    expect(resValid.status).toBe(200);
    const validJson = await resValid.json();
    expect(validJson.ok).toBe(true);
    expect(validJson.data.sessionId).toBeTruthy();
    expect(validJson.data.metadata.title).toBe('How Gravity Curves Light');

    // Verify zero library rows were created
    const db = getDatabase(process.env.DATABASE_PATH);
    expect(db.prepare('SELECT COUNT(*) AS c FROM projects').get().c).toBe(0);

    // 2. Large 12 MB MP4 (> default 10 MB middleware limit) streams cleanly
    const fdLarge = new FormData();
    fdLarge.append(
      'video',
      new File([makeMp4Buffer(12 * 1024 * 1024)], 'large_12mb.mp4', {
        type: 'video/mp4',
      })
    );
    const resLarge = await directAnalyzeRoute(
      new NextRequest('http://localhost:3000/api/publish/direct/analyze', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
        },
        body: fdLarge,
      })
    );
    expect(resLarge.status).toBe(200);
    const largeJson = await resLarge.json();
    expect(largeJson.data.video.fileSizeBytes).toBe(12 * 1024 * 1024);
    await cleanupDirectTempSession(largeJson.data.sessionId, process.env.STORAGE_PATH);
    await cleanupDirectTempSession(validJson.data.sessionId, process.env.STORAGE_PATH);

    // 3. Unsupported file returns clear 400 error
    const fdBad = new FormData();
    fdBad.append(
      'video',
      new File([Buffer.from('plain text')], 'notes.txt', { type: 'text/plain' })
    );
    const resBad = await directAnalyzeRoute(
      new NextRequest('http://localhost:3000/api/publish/direct/analyze', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
        },
        body: fdBad,
      })
    );
    expect(resBad.status).toBe(400);
    const badJson = await resBad.json();
    expect(badJson.error.message).toContain('Unsupported video format');

    // 4. Gemini upload/processing failures preserve sessionId and return helpful error
    spyProvider.mockReturnValue({
      analyseVideoFileAndGenerateMetadata: vi.fn(async () => {
        throw new AiProviderError(
          'AI_VIDEO_PROCESSING_FAILED',
          'The AI assistant could not process this video file. Try exporting as standard MP4 (H.264/AAC) and retry.',
          422
        );
      }),
    });

    const fdFail = new FormData();
    fdFail.append(
      'video',
      new File([makeMp4Buffer(2048)], 'unreadable.mp4', { type: 'video/mp4' })
    );
    const resFail = await directAnalyzeRoute(
      new NextRequest('http://localhost:3000/api/publish/direct/analyze', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
        },
        body: fdFail,
      })
    );
    expect(resFail.status).toBe(422);
    const failJson = await resFail.json();
    expect(failJson.error.code).toBe('AI_VIDEO_PROCESSING_FAILED');
    expect(failJson.data?.sessionId).toBeTruthy();
    await cleanupDirectTempSession(failJson.data.sessionId, process.env.STORAGE_PATH);
    spyProvider.mockRestore();
  });

  it('rotates through fallback Gemini models when a model is unavailable or rate-limited, and never rotates on invalid API key', async () => {
    expect(getCandidateGeminiModels('gemini-2.5-pro')).toEqual([
      'gemini-2.5-pro',
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite',
      'gemini-2.0-flash',
    ]);

    const stored = await storeDirectTempVideo({
      buffer: makeMp4Buffer(2048),
      originalFilename: 'rotate.mp4',
      mimeType: 'video/mp4',
      storageRoot: process.env.STORAGE_PATH,
    });

    const attemptedModels = [];
    const deletedNames = [];

    const rotatingClient = {
      files: {
        upload: vi.fn(async () => ({
          name: 'files/rotate-1',
          uri: 'https://generativelanguage.googleapis.com/v1beta/files/rotate-1',
          mimeType: 'video/mp4',
          state: 'ACTIVE',
        })),
        delete: vi.fn(async ({ name }) => {
          deletedNames.push(name);
          return {};
        }),
      },
      models: {
        generateContent: vi.fn(async ({ model }) => {
          attemptedModels.push(model);
          if (model === 'gemini-2.5-flash') {
            const err = new Error('models/gemini-2.5-flash is not found');
            err.status = 404;
            throw err;
          }
          if (model === 'gemini-2.5-flash-lite') {
            const err = new Error('RESOURCE_EXHAUSTED quota exceeded');
            err.status = 429;
            throw err;
          }
          return {
            text: JSON.stringify({
              title: 'Rotated Model Title',
              alternateTitles: [],
              description: 'Generated after model rotation.',
              hashtags: ['#Shorts'],
              tags: ['test'],
              categoryId: '28',
              categoryName: 'Science & Technology',
              madeForKids: false,
              audienceReason: 'General.',
              thumbnailText: 'ROTATED',
              thumbnailConcept: 'Visual.',
              pinnedComment: 'Comment?',
              contentSummary: 'Observed visual.',
              needsVerification: '',
            }),
          };
        }),
      },
    };

    const provider = createGeminiProvider();
    const res = await provider.analyseVideoFileAndGenerateMetadata({
      filePath: stored.fullPath,
      clientOverride: rotatingClient,
      pollIntervalMs: 0,
    });

    expect(attemptedModels).toEqual([
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite',
      'gemini-2.5-pro',
    ]);
    expect(res.title).toBe('Rotated Model Title');
    expect(deletedNames).toEqual(['files/rotate-1']);

    // Auth error (401/403) must fail immediately without rotating models
    const authAttempts = [];
    const badAuthClient = {
      files: rotatingClient.files,
      models: {
        generateContent: vi.fn(async ({ model }) => {
          authAttempts.push(model);
          const err = new Error('API key not valid');
          err.status = 403;
          throw err;
        }),
      },
    };

    await expect(
      provider.analyseVideoFileAndGenerateMetadata({
        filePath: stored.fullPath,
        clientOverride: badAuthClient,
        pollIntervalMs: 0,
      })
    ).rejects.toMatchObject({ code: 'AI_AUTH_FAILED' });
    expect(authAttempts).toEqual(['gemini-2.5-flash']);

    await cleanupDirectTempSession(stored.sessionId, process.env.STORAGE_PATH);
  });
});
