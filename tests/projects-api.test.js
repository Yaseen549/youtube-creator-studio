import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/constants';
import { closeDatabase } from '@/lib/db/database';
import { createSessionToken } from '@/services/security/session';
import { GET as getProjects, POST as postProjects } from '@/app/api/projects/route';
import {
  DELETE as deleteProjectRoute,
  GET as getProjectRoute,
  PATCH as patchProjectRoute,
} from '@/app/api/projects/[id]/route';
import { GET as streamVideoRoute } from '@/app/api/videos/[id]/stream/route';
import {
  GET as getInspect,
  POST as postInspect,
} from '@/app/api/videos/inspect/route';

const ORIGINAL_ENV = { ...process.env };

function makeFakeMp4File(name = 'test.mp4', brand = 'isom') {
  const buf = Buffer.alloc(64);
  buf.writeUInt32BE(24, 0);
  buf.write('ftyp', 4, 'ascii');
  buf.write(brand, 8, 'ascii');
  return new File([buf], name, { type: 'video/mp4' });
}

describe('Phase 2 API authorization, SQLite import & Range streaming', () => {
  const sessionSecret = crypto.randomBytes(32).toString('hex');
  let tempDir;

  beforeEach(async () => {
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cs-api-test-'));
    process.env.DATABASE_PATH = path.join(tempDir, 'data', 'studio.db');
    process.env.STORAGE_PATH = path.join(tempDir, 'storage');
    process.env.FFPROBE_PATH = '/nonexistent/ffprobe';
  });

  afterEach(async () => {
    closeDatabase(process.env.DATABASE_PATH);
    process.env = { ...ORIGINAL_ENV };
    await fsp.rm(tempDir, { recursive: true, force: true });
  });

  it('rejects unauthenticated requests to /api/projects and /api/videos/inspect', async () => {
    process.env.NODE_ENV = 'production';
    process.env.OWNER_ACCESS_PASSWORD = 'owner-pass-value';
    process.env.OWNER_SESSION_SECRET = sessionSecret;

    const projRes = await getProjects(new NextRequest('http://localhost:3000/api/projects'));
    expect(projRes.status).toBe(401);

    const inspectRes = await getInspect(
      new NextRequest('http://localhost:3000/api/videos/inspect')
    );
    expect(inspectRes.status).toBe(401);
  });

  it('imports MP4 to local storage + SQLite, streams Range bytes, updates script, and deletes safely', async () => {
    process.env.NODE_ENV = 'production';
    process.env.OWNER_ACCESS_PASSWORD = 'owner-pass-value';
    process.env.OWNER_SESSION_SECRET = sessionSecret;

    const token = await createSessionToken(sessionSecret, 3600);
    const authHeaders = {
      host: 'localhost:3000',
      origin: 'http://localhost:3000',
      cookie: `${SESSION_COOKIE_NAME}=${token}`,
    };

    const form = new FormData();
    form.append('file', makeFakeMp4File('gravity_short.mp4'));
    form.append('title', 'Gravity Explained');
    form.append('scriptText', 'Why does gravity bend light?');
    form.append('scriptSource', 'manual');
    form.append('browserWidth', '1080');
    form.append('browserHeight', '1920');
    form.append('browserDuration', '35.2');

    const createRes = await postProjects(
      new NextRequest('http://localhost:3000/api/projects', {
        method: 'POST',
        headers: authHeaders,
        body: form,
      })
    );
    expect(createRes.status).toBe(201);
    const createJson = await createRes.json();
    const project = createJson.data.project;
    expect(project.title).toBe('Gravity Explained');
    expect(project.video.aspect_ratio).toBe('9:16');
    expect(project.script_text).toBe('Why does gravity bend light?');

    // List library
    const listRes = await getProjects(
      new NextRequest('http://localhost:3000/api/projects?search=Gravity', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
      })
    );
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.data.items).toHaveLength(1);

    // Get detail
    const detailRes = await getProjectRoute(
      new NextRequest(`http://localhost:3000/api/projects/${project.id}`, {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
      }),
      { params: Promise.resolve({ id: project.id }) }
    );
    expect(detailRes.status).toBe(200);

    // Stream video with HTTP Range header
    const streamRes = await streamVideoRoute(
      new NextRequest(`http://localhost:3000/api/videos/${project.video.id}/stream`, {
        headers: {
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
          range: 'bytes=0-15',
        },
      }),
      { params: Promise.resolve({ id: project.video.id }) }
    );
    expect(streamRes.status).toBe(206);
    expect(streamRes.headers.get('content-range')).toBe('bytes 0-15/64');

    // Update title & script
    const patchRes = await patchProjectRoute(
      new NextRequest(`http://localhost:3000/api/projects/${project.id}`, {
        method: 'PATCH',
        headers: { ...authHeaders, 'content-type': 'application/json' },
        body: JSON.stringify({
          title: 'Gravity & Spacetime',
          scriptText: 'Updated script line.',
        }),
      }),
      { params: Promise.resolve({ id: project.id }) }
    );
    expect(patchRes.status).toBe(200);
    const patchJson = await patchRes.json();
    expect(patchJson.data.project.title).toBe('Gravity & Spacetime');

    // Delete project & verify stream now 404s
    const delRes = await deleteProjectRoute(
      new NextRequest(`http://localhost:3000/api/projects/${project.id}`, {
        method: 'DELETE',
        headers: authHeaders,
      }),
      { params: Promise.resolve({ id: project.id }) }
    );
    expect(delRes.status).toBe(200);

    const afterDelStream = await streamVideoRoute(
      new NextRequest(`http://localhost:3000/api/videos/${project.video.id}/stream`, {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${token}` },
      }),
      { params: Promise.resolve({ id: project.video.id }) }
    );
    expect(afterDelStream.status).toBe(404);
  });

  it('validates MP4 containers on POST /api/videos/inspect and never fakes FFprobe extraction', async () => {
    process.env.NODE_ENV = 'production';
    process.env.OWNER_ACCESS_PASSWORD = 'owner-pass-value';
    process.env.OWNER_SESSION_SECRET = sessionSecret;

    const token = await createSessionToken(sessionSecret, 3600);

    const badForm = new FormData();
    badForm.append('file', new File(['not a real mp4'], 'fake.mp4', { type: 'video/mp4' }));
    badForm.append('declaredSizeBytes', '14');
    badForm.append('declaredFilename', 'fake.mp4');

    const badRes = await postInspect(
      new NextRequest('http://localhost:3000/api/videos/inspect', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
        },
        body: badForm,
      })
    );
    expect(badRes.status).toBe(400);
    const badJson = await badRes.json();
    expect(badJson.error.code).toBe('INVALID_MP4_CONTAINER');

    const goodForm = new FormData();
    goodForm.append('mode', 'header_only');
    goodForm.append('file', makeFakeMp4File('short.mp4'));
    goodForm.append('declaredSizeBytes', '1048576');
    goodForm.append('declaredFilename', 'short.mp4');
    goodForm.append('browserWidth', '1080');
    goodForm.append('browserHeight', '1920');
    goodForm.append('browserDuration', '42.5');

    const goodRes = await postInspect(
      new NextRequest('http://localhost:3000/api/videos/inspect', {
        method: 'POST',
        headers: {
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
          cookie: `${SESSION_COOKIE_NAME}=${token}`,
        },
        body: goodForm,
      })
    );
    expect(goodRes.status).toBe(200);
    const goodJson = await goodRes.json();
    expect(goodJson.data.isValid).toBe(true);
    expect(goodJson.data.ffprobeAvailable).toBe(false);
    expect(goodJson.data.ffprobeExtracted).toBe(false);
    expect(goodJson.data.metadata.fps).toBeNull();
    expect(goodJson.data.metadata.videoCodec).toBeNull();
    expect(goodJson.data.metadata.aspectRatio).toBe('9:16');
  });
});
