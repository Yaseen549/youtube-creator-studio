import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  closeDatabase,
  getDatabase,
  listAppliedMigrations,
  withTransaction,
} from '@/lib/db/database';
import { resolveSafeStoragePath } from '@/services/storage/storageService';
import { storeUploadedVideo } from '@/services/storage/videoStorage';
import {
  deleteProject,
  DuplicateVideoError,
  getDashboardOverview,
  getProjectById,
  importProjectWithVideo,
  listProjects,
  updateProjectDetails,
} from '@/services/projects/projectService';

function makeValidMp4Buffer(label = 'clip') {
  const buf = Buffer.alloc(64);
  buf.writeUInt32BE(24, 0);
  buf.write('ftyp', 4, 'ascii');
  buf.write('isom', 8, 'ascii');
  buf.write(label, 16, 'ascii');
  return buf;
}

describe('SQLite initialization, local storage & Phase 2 project persistence', () => {
  let tempRoot;
  let dbPath;
  let storagePath;

  beforeEach(async () => {
    tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'creator-studio-test-'));
    dbPath = path.join(tempRoot, 'data', 'studio.db');
    storagePath = path.join(tempRoot, 'storage');
    process.env.FFPROBE_PATH = '/nonexistent/ffprobe';
  });

  afterEach(async () => {
    closeDatabase(dbPath);
    await fsp.rm(tempRoot, { recursive: true, force: true });
  });

  it('auto-initializes SQLite, creates all 9 tables, and records applied migrations', () => {
    const db = getDatabase(dbPath);
    expect(fs.existsSync(dbPath)).toBe(true);

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name ASC")
      .all()
      .map((r) => r.name);

    expect(tables).toEqual(
      expect.arrayContaining([
        'application_settings',
        'assets',
        'projects',
        'publishing_history',
        'publishing_jobs',
        'schema_migrations',
        'scripts',
        'video_metadata',
        'videos',
        'youtube_connections',
      ])
    );

    const applied = listAppliedMigrations(dbPath);
    expect(applied.length).toBe(4);
    expect(applied[0].version).toBe('20261221170000');
    expect(applied[1].version).toBe('20261221180000');
    expect(applied[2].version).toBe('20261221190000');
    expect(applied[3].version).toBe('20261221200000');

    const settings = db.prepare('SELECT * FROM application_settings WHERE id = 1').get();
    expect(settings.default_privacy).toBe('private');
    expect(settings.default_timezone).toBe('UTC');
    expect(settings.image_provider).toBe('none');
  });

  it('rolls back failed transactions cleanly', () => {
    getDatabase(dbPath);
    expect(() =>
      withTransaction((tx) => {
        tx.prepare('INSERT INTO projects (id, title) VALUES (?, ?)').run('p1', 'Should Rollback');
        throw new Error('simulated failure');
      }, dbPath)
    ).toThrow('simulated failure');

    const row = getDatabase(dbPath)
      .prepare('SELECT * FROM projects WHERE id = ?')
      .get('p1');
    expect(row).toBeUndefined();
  });

  it('prevents path traversal in local filesystem storage', () => {
    expect(() => resolveSafeStoragePath('../escape.mp4', storagePath)).toThrow('Path traversal');
    expect(() => resolveSafeStoragePath('/etc/passwd', storagePath)).toThrow('Unsafe storage path');
    expect(() => resolveSafeStoragePath('videos/bad\0.mp4', storagePath)).toThrow('Unsafe storage path');

    const safe = resolveSafeStoragePath('videos/sample.mp4', storagePath);
    expect(safe.startsWith(path.resolve(storagePath))).toBe(true);
  });

  it('rejects non-MP4 buffers in storeUploadedVideo and leaves zero temp/final files', async () => {
    await expect(
      storeUploadedVideo({
        buffer: Buffer.from('not an mp4 file'),
        originalFilename: 'fake.mp4',
        mimeType: 'video/mp4',
        storageRoot: storagePath,
      })
    ).rejects.toThrow('valid MP4');

    const tempFiles = await fsp.readdir(path.join(storagePath, 'temp'));
    const videoFiles = await fsp.readdir(path.join(storagePath, 'videos'));
    expect(tempFiles).toHaveLength(0);
    expect(videoFiles).toHaveLength(0);
  });

  it('persists imported video, survives DB reopen, prevents duplicates, updates scripts, and deletes files cleanly', async () => {
    const mp4Buf = makeValidMp4Buffer('quantum');
    const created = await importProjectWithVideo({
      buffer: mp4Buf,
      originalFilename: 'quantum_short.mp4',
      mimeType: 'video/mp4',
      declaredSizeBytes: mp4Buf.length,
      browserSpecs: { width: 1080, height: 1920, durationSeconds: 42.5 },
      title: 'Quantum Tunneling Short',
      scriptText: 'Particles can tunnel through barriers.',
      scriptSource: 'manual',
      dbPath,
      storageRoot: storagePath,
    });

    expect(created.id).toBeTruthy();
    expect(created.video.stored_filename).toMatch(/\.mp4$/);
    expect(created.video.inspection_source).toBe('browser');
    expect(created.video.fps).toBeNull();
    expect(created.script_text).toBe('Particles can tunnel through barriers.');

    const storedAbs = resolveSafeStoragePath(created.video.storage_path, storagePath);
    expect(fs.existsSync(storedAbs)).toBe(true);

    // Duplicate checksum prevention
    await expect(
      importProjectWithVideo({
        buffer: mp4Buf,
        originalFilename: 'quantum_short.mp4',
        mimeType: 'video/mp4',
        declaredSizeBytes: mp4Buf.length,
        browserSpecs: { width: 1080, height: 1920, durationSeconds: 42.5 },
        dbPath,
        storageRoot: storagePath,
      })
    ).rejects.toBeInstanceOf(DuplicateVideoError);

    // Simulate server restart by closing and re-opening SQLite connection
    closeDatabase(dbPath);
    const items = listProjects({ search: 'quantum', dbPath });
    expect(items).toHaveLength(1);
    expect(items[0].video.aspect_ratio).toBe('9:16');

    const overview = getDashboardOverview(dbPath);
    expect(overview.stats.drafts).toBe(1);

    const updated = updateProjectDetails(
      created.id,
      {
        title: 'Quantum Tunneling Explained',
        scriptText: 'Updated narration script.',
        scriptSource: 'manual',
      },
      dbPath
    );
    expect(updated.title).toBe('Quantum Tunneling Explained');
    expect(updated.script_text).toBe('Updated narration script.');

    const reloaded = getProjectById(created.id, dbPath);
    expect(reloaded.title).toBe('Quantum Tunneling Explained');

    // Delete removes both DB record and disk MP4 file
    const deleted = await deleteProject(created.id, dbPath, storagePath);
    expect(deleted).toBe(true);
    expect(fs.existsSync(storedAbs)).toBe(false);
    expect(getProjectById(created.id, dbPath)).toBeNull();
  });
});
