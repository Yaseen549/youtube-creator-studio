import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/constants';
import { closeDatabase } from '@/lib/db/database';
import {
  extractImageDimensions,
  validateImageMagicBytes,
  validateThumbnailSpec,
} from '@/lib/validation/thumbnailRules';
import { createSessionToken } from '@/services/security/session';
import { importProjectWithVideo } from '@/services/projects/projectService';
import { getImageProvider } from '@/services/image/provider';
import { ImageProviderNotConfiguredError } from '@/services/image/nullProvider';
import { resolveSafeStoragePath } from '@/services/storage/storageService';
import { POST as postThumbnail } from '@/app/api/thumbnails/route';
import { POST as postGenerateThumbnail } from '@/app/api/thumbnails/generate/route';
import {
  DELETE as deleteAssetRoute,
  PATCH as patchAssetRoute,
} from '@/app/api/assets/[id]/route';
import { GET as getAssetFileRoute } from '@/app/api/assets/[id]/file/route';

const ORIGINAL_ENV = { ...process.env };

function makePngBuffer(width = 1080, height = 1920) {
  const buf = Buffer.alloc(32);
  // PNG signature
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(buf, 0);
  // IHDR chunk length (13) + type
  buf.writeUInt32BE(13, 8);
  buf.write('IHDR', 12, 'ascii');
  buf.writeUInt32BE(width, 16);
  buf.writeUInt32BE(height, 20);
  return buf;
}

function makeJpegBuffer(width = 1280, height = 720) {
  const buf = Buffer.alloc(24);
  // SOI FF D8 + SOF0 FF C0
  buf[0] = 0xff;
  buf[1] = 0xd8;
  buf[2] = 0xff;
  buf[3] = 0xc0;
  buf.writeUInt16BE(17, 4); // segment length
  buf[6] = 8; // precision
  buf.writeUInt16BE(height, 7);
  buf.writeUInt16BE(width, 9);
  buf[11] = 3; // components
  buf[22] = 0xff;
  buf[23] = 0xd9; // EOI
  return buf;
}

function makeMp4Buf(tag = 'thumb-test') {
  const buf = Buffer.alloc(64);
  buf.writeUInt32BE(24, 0);
  buf.write('ftyp', 4, 'ascii');
  buf.write('isom', 8, 'ascii');
  buf.write(tag, 16, 'ascii');
  return buf;
}

describe('Phase 4 thumbnail validation & image abstraction', () => {
  it('validates PNG and JPEG magic bytes and rejects disguised files', () => {
    expect(validateImageMagicBytes(makePngBuffer())).toEqual({
      valid: true,
      mimeType: 'image/png',
    });
    expect(validateImageMagicBytes(makeJpegBuffer())).toEqual({
      valid: true,
      mimeType: 'image/jpeg',
    });
    expect(validateImageMagicBytes(Buffer.from('<html>not image</html>')).valid).toBe(false);
  });

  it('extracts PNG and JPEG dimensions accurately', () => {
    expect(extractImageDimensions(makePngBuffer(1080, 1920), 'image/png')).toEqual({
      width: 1080,
      height: 1920,
    });
    expect(extractImageDimensions(makeJpegBuffer(1280, 720), 'image/jpeg')).toEqual({
      width: 1280,
      height: 720,
    });
  });

  it('validates thumbnail specs and produces Shorts aspect guidance', () => {
    const goodShorts = validateThumbnailSpec({
      fileSizeBytes: 1024 * 500,
      mimeType: 'image/png',
      width: 1080,
      height: 1920,
      videoFormat: 'shorts',
    });
    expect(goodShorts.isValid).toBe(true);
    expect(goodShorts.warnings).toHaveLength(0);

    const landscapeOnShorts = validateThumbnailSpec({
      fileSizeBytes: 1024 * 500,
      mimeType: 'image/jpeg',
      width: 1280,
      height: 720,
      videoFormat: 'shorts',
    });
    expect(landscapeOnShorts.isValid).toBe(true);
    expect(landscapeOnShorts.warnings[0]).toContain('9:16');

    const tooLarge = validateThumbnailSpec({
      fileSizeBytes: 51 * 1024 * 1024,
      mimeType: 'image/png',
      width: 1080,
      height: 1920,
    });
    expect(tooLarge.isValid).toBe(false);
  });

  it('keeps IMAGE_PROVIDER=none unconfigured and fails honestly without mocking', async () => {
    const provider = getImageProvider(null, { IMAGE_PROVIDER: 'none' });
    expect(provider.configured).toBe(false);
    await expect(provider.generateThumbnailImage({ prompt: 'test' })).rejects.toBeInstanceOf(
      ImageProviderNotConfiguredError
    );
  });
});

describe('Phase 4 thumbnail & asset API routes', () => {
  const sessionSecret = crypto.randomBytes(32).toString('hex');
  let tempDir;

  beforeEach(async () => {
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cs-thumb-test-'));
    process.env.NODE_ENV = 'production';
    process.env.OWNER_ACCESS_PASSWORD = 'owner-pass-value';
    process.env.OWNER_SESSION_SECRET = sessionSecret;
    process.env.DATABASE_PATH = path.join(tempDir, 'data', 'studio.db');
    process.env.STORAGE_PATH = path.join(tempDir, 'storage');
    process.env.FFPROBE_PATH = '/nonexistent/ffprobe';
    process.env.IMAGE_PROVIDER = 'none';
  });

  afterEach(async () => {
    closeDatabase(process.env.DATABASE_PATH);
    process.env = { ...ORIGINAL_ENV };
    await fsp.rm(tempDir, { recursive: true, force: true });
  });

  it('uploads, switches, serves, downloads, and deletes thumbnails on disk and in SQLite', async () => {
    const project = await importProjectWithVideo({
      buffer: makeMp4Buf('thumb-proj'),
      originalFilename: 'short.mp4',
      declaredSizeBytes: 64,
      browserSpecs: { width: 1080, height: 1920, durationSeconds: 30 },
    });

    // Unauthenticated rejected
    const unauth = await postThumbnail(
      new NextRequest('http://localhost:3000/api/thumbnails', {
        method: 'POST',
        headers: { host: 'localhost:3000', origin: 'http://localhost:3000' },
      })
    );
    expect(unauth.status).toBe(401);

    const token = await createSessionToken(sessionSecret, 3600);
    const authHeaders = {
      host: 'localhost:3000',
      origin: 'http://localhost:3000',
      cookie: `${SESSION_COOKIE_NAME}=${token}`,
    };

    // Disguised file rejected
    const badForm = new FormData();
    badForm.append('projectId', project.id);
    badForm.append('file', new File(['not png'], 'fake.png', { type: 'image/png' }));
    const badRes = await postThumbnail(
      new NextRequest('http://localhost:3000/api/thumbnails', {
        method: 'POST',
        headers: authHeaders,
        body: badForm,
      })
    );
    expect(badRes.status).toBe(400);

    // Upload PNG #1 (1080x1920)
    const pngForm = new FormData();
    pngForm.append('projectId', project.id);
    pngForm.append('file', new File([makePngBuffer(1080, 1920)], 'cover1.png', { type: 'image/png' }));
    const pngRes = await postThumbnail(
      new NextRequest('http://localhost:3000/api/thumbnails', {
        method: 'POST',
        headers: authHeaders,
        body: pngForm,
      })
    );
    expect(pngRes.status).toBe(201);
    const pngJson = await pngRes.json();
    const asset1 = pngJson.data.asset;
    expect(asset1.width).toBe(1080);
    expect(asset1.height).toBe(1920);
    expect(asset1.is_active).toBe(true);
    const diskPath1 = resolveSafeStoragePath(asset1.storage_path, process.env.STORAGE_PATH);
    expect(fs.existsSync(diskPath1)).toBe(true);

    // Serve inline & download attachment
    const fileRes = await getAssetFileRoute(
      new NextRequest(`http://localhost:3000/api/assets/${asset1.id}/file?download=1`, {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
      }),
      { params: Promise.resolve({ id: asset1.id }) }
    );
    expect(fileRes.status).toBe(200);
    expect(fileRes.headers.get('content-type')).toBe('image/png');
    expect(fileRes.headers.get('content-disposition')).toContain('attachment');

    // Upload JPG #2 -> becomes active, PNG #1 deactivated
    const jpgForm = new FormData();
    jpgForm.append('projectId', project.id);
    jpgForm.append('file', new File([makeJpegBuffer(1080, 1920)], 'cover2.jpg', { type: 'image/jpeg' }));
    const jpgRes = await postThumbnail(
      new NextRequest('http://localhost:3000/api/thumbnails', {
        method: 'POST',
        headers: authHeaders,
        body: jpgForm,
      })
    );
    expect(jpgRes.status).toBe(201);
    const jpgJson = await jpgRes.json();
    expect(jpgJson.data.project.active_thumbnail.id).toBe(jpgJson.data.asset.id);
    expect(jpgJson.data.project.assets).toHaveLength(2);

    // Switch back to PNG #1 via PATCH
    const switchRes = await patchAssetRoute(
      new NextRequest(`http://localhost:3000/api/assets/${asset1.id}`, {
        method: 'PATCH',
        headers: authHeaders,
      }),
      { params: Promise.resolve({ id: asset1.id }) }
    );
    expect(switchRes.status).toBe(200);
    expect((await switchRes.json()).data.project.active_thumbnail.id).toBe(asset1.id);

    // Delete PNG #1 -> removes disk file & DB row
    const delRes = await deleteAssetRoute(
      new NextRequest(`http://localhost:3000/api/assets/${asset1.id}`, {
        method: 'DELETE',
        headers: authHeaders,
      }),
      { params: Promise.resolve({ id: asset1.id }) }
    );
    expect(delRes.status).toBe(200);
    expect(fs.existsSync(diskPath1)).toBe(false);

    // Generate endpoint returns honest 501 when IMAGE_PROVIDER=none
    const genRes = await postGenerateThumbnail(
      new NextRequest('http://localhost:3000/api/thumbnails/generate', {
        method: 'POST',
        headers: { ...authHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({ projectId: project.id, prompt: 'test' }),
      })
    );
    expect(genRes.status).toBe(501);
    expect((await genRes.json()).error.code).toBe('IMAGE_PROVIDER_NOT_CONFIGURED');
  });
});
