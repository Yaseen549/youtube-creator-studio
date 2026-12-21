import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { SESSION_COOKIE_NAME } from '@/lib/constants';
import { closeDatabase } from '@/lib/db/database';
import { createSessionToken } from '@/services/security/session';
import { importProjectWithVideo } from '@/services/projects/projectService';
import {
  analyzeProjectContext,
  generateProjectMetadata,
  MissingContextError,
  regenerateProjectMetadataField,
  saveManualMetadataEdits,
} from '@/services/ai/metadataService';
import { normalizeMetadataPackage } from '@/services/ai/schemas';
import { createGeminiProvider } from '@/services/ai/geminiProvider';
import { POST as postAnalyze } from '@/app/api/ai/analyze/route';
import { POST as postGenerate } from '@/app/api/ai/generate/route';
import { POST as postRegenerate } from '@/app/api/ai/regenerate/route';
import { PATCH as patchMetadata } from '@/app/api/projects/[id]/metadata/route';

const ORIGINAL_ENV = { ...process.env };

function makeMp4Buf(tag = 'ai-test') {
  const buf = Buffer.alloc(64);
  buf.writeUInt32BE(24, 0);
  buf.write('ftyp', 4, 'ascii');
  buf.write('isom', 8, 'ascii');
  buf.write(tag, 16, 'ascii');
  return buf;
}

function makeFakeAiProvider() {
  return {
    id: 'gemini',
    model: 'gemini-2.5-flash',
    async analyseVideoContext() {
      return {
        mainSubject: 'Quantum Tunneling',
        mainMessage: 'Particles can cross energy barriers probabilistically.',
        importantFacts: ['Wavefunctions extend slightly past barriers.'],
        targetAudience: 'Curious science learners',
        contentCategory: 'Science & Technology',
        tone: 'Clear and energetic',
        detectedFormat: 'shorts',
        potentiallyMisleadingClaims: [],
        keyEntitiesAndTerminology: ['Quantum tunneling', 'Wavefunction'],
        canonVsTheoryNotes: '',
        suggestedMadeForKids: false,
      };
    },
    async generateCompleteMetadata() {
      return normalizeMetadataPackage(
        {
          titleOptions: [
            'How Quantum Tunneling Works in 45 Seconds',
            'Particles Can Walk Through Walls?!',
            'Quantum Tunneling Explained Simply',
          ],
          shortDescription: 'Particles do not always bounce back — sometimes they tunnel right through.',
          longDescription:
            'In quantum mechanics, particles behave like probability waves that can cross barriers.',
          hashtags: ['#QuantumPhysics', '#Science'],
          searchTags: ['quantum tunneling', 'physics shorts', 'science explained'],
          suggestedCategory: { id: '28', name: 'Science & Technology' },
          suggestedPlaylistName: 'Quantum Shorts',
          thumbnailText: 'WALK THROUGH WALLS?',
          thumbnailConcept: 'Glowing wave passing through a sleek dark barrier.',
          suggestedPinnedComment: 'Which quantum phenomenon should we unpack next?',
          chapters: [],
        },
        'shorts'
      );
    },
    async regenerateField(_ctx, _current, fieldName) {
      if (fieldName === 'shortDescription') {
        return 'A 45-second breakdown of how quantum tunneling powers stars and electronics.';
      }
      if (fieldName === 'titleOptions') {
        return [
          'Why Stars Shine: Quantum Tunneling',
          'Quantum Tunneling in Under a Minute',
          'The Physics Trick Behind Your Phone',
        ];
      }
      return 'Refreshed value';
    },
  };
}

describe('Phase 3 AI schemas, metadata orchestration & manual-edit protection', () => {
  let tempDir;
  let dbPath;
  let storagePath;

  beforeEach(async () => {
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cs-ai-test-'));
    dbPath = path.join(tempDir, 'data', 'studio.db');
    storagePath = path.join(tempDir, 'storage');
    process.env.DATABASE_PATH = dbPath;
    process.env.STORAGE_PATH = storagePath;
    process.env.FFPROBE_PATH = '/nonexistent/ffprobe';
  });

  afterEach(async () => {
    closeDatabase(dbPath);
    process.env = { ...ORIGINAL_ENV };
    await fsp.rm(tempDir, { recursive: true, force: true });
  });

  it('normalizes YouTube constraints: <=100 char titles, <=500 char tags, and #Shorts', () => {
    const longTitle = 'A'.repeat(130);
    const manyTags = Array.from({ length: 30 }, (_, i) => `keyword-number-${i}-extremely-long`);
    const normalized = normalizeMetadataPackage(
      {
        titleOptions: [longTitle, 'Second Title', 'Third Title'],
        shortDescription: 'Hook',
        longDescription: 'Details',
        hashtags: ['science', 'Science', 'physics'],
        searchTags: manyTags,
        suggestedCategory: { id: '27', name: 'Education' },
      },
      'shorts'
    );

    expect(normalized.titleOptions[0].length).toBe(100);
    expect(normalized.hashtags[0]).toBe('#Shorts');
    expect(normalized.hashtags.filter((h) => h.toLowerCase() === '#science')).toHaveLength(1);
    expect(normalized.searchTags.join(',').length).toBeLessThanOrEqual(500);
  });

  it('refuses AI generation with MissingContextError when both script and notes are empty', async () => {
    const project = await importProjectWithVideo({
      buffer: makeMp4Buf('nocontext'),
      originalFilename: 'mystery_clip.mp4',
      declaredSizeBytes: 64,
      browserSpecs: { width: 1080, height: 1920, durationSeconds: 30 },
      title: 'Mystery Clip',
      dbPath,
      storageRoot: storagePath,
    });

    await expect(
      analyzeProjectContext({
        projectId: project.id,
        providerOverride: makeFakeAiProvider(),
        dbPath,
      })
    ).rejects.toBeInstanceOf(MissingContextError);
  });

  it('fails cleanly when GEMINI_API_KEY is missing without leaking secrets', async () => {
    const provider = createGeminiProvider({ GEMINI_API_KEY: '' });
    await expect(
      provider.analyseVideoContext({
        project: { title: 'Test', video_format: 'shorts' },
        script: { content: 'Quantum tunneling' },
      })
    ).rejects.toThrow('AI setup required');
  });

  it('persists generated metadata, protects manual edits on regenerate, and refreshes single fields', async () => {
    const project = await importProjectWithVideo({
      buffer: makeMp4Buf('quantum-ai'),
      originalFilename: 'quantum.mp4',
      declaredSizeBytes: 64,
      browserSpecs: { width: 1080, height: 1920, durationSeconds: 45 },
      title: 'Quantum Short',
      scriptText: 'Quantum tunneling allows particles to cross barriers.',
      scriptSource: 'manual',
      dbPath,
      storageRoot: storagePath,
    });

    const provider = makeFakeAiProvider();
    const generated = await generateProjectMetadata({
      projectId: project.id,
      providerOverride: provider,
      dbPath,
    });

    expect(generated.project.status).toBe('Ready');
    expect(generated.project.metadata.title_options).toHaveLength(3);
    expect(generated.project.metadata.hashtags).toContain('#Shorts');
    expect(generated.project.metadata.category_id).toBe('28');

    // Creator manually edits selectedTitle and longDescription
    const edited = saveManualMetadataEdits({
      projectId: project.id,
      updates: {
        selectedTitle: 'My Custom Hand-Edited Title',
        longDescription: 'My custom description that must not be overwritten.',
      },
      dbPath,
    });
    expect(edited.metadata.edited_fields.selectedTitle).toBe(true);
    expect(edited.metadata.edited_fields.longDescription).toBe(true);

    // Regenerate All without overwriteEditedFields keeps manual edits intact
    const refreshed = await generateProjectMetadata({
      projectId: project.id,
      overwriteEditedFields: false,
      providerOverride: provider,
      dbPath,
    });
    expect(refreshed.preservedEditedFields).toEqual(
      expect.arrayContaining(['selectedTitle', 'longDescription'])
    );
    expect(refreshed.project.metadata.selected_title).toBe('My Custom Hand-Edited Title');
    expect(refreshed.project.metadata.long_description).toBe(
      'My custom description that must not be overwritten.'
    );

    // Single-field regeneration updates ONLY shortDescription
    const singleRegen = await regenerateProjectMetadataField({
      projectId: project.id,
      fieldName: 'shortDescription',
      providerOverride: provider,
      dbPath,
    });
    expect(singleRegen.project.metadata.short_description).toContain('stars and electronics');
    expect(singleRegen.project.metadata.selected_title).toBe('My Custom Hand-Edited Title');
  });
});

describe('Phase 3 AI & metadata API route contracts', () => {
  const sessionSecret = crypto.randomBytes(32).toString('hex');
  let tempDir;

  beforeEach(async () => {
    tempDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'cs-ai-route-'));
    process.env.NODE_ENV = 'production';
    process.env.OWNER_ACCESS_PASSWORD = 'owner-pass-value';
    process.env.OWNER_SESSION_SECRET = sessionSecret;
    process.env.DATABASE_PATH = path.join(tempDir, 'data', 'studio.db');
    process.env.STORAGE_PATH = path.join(tempDir, 'storage');
    process.env.FFPROBE_PATH = '/nonexistent/ffprobe';
    process.env.GEMINI_API_KEY = '';
  });

  afterEach(async () => {
    closeDatabase(process.env.DATABASE_PATH);
    process.env = { ...ORIGINAL_ENV };
    await fsp.rm(tempDir, { recursive: true, force: true });
  });

  it('enforces auth, returns 422 NEEDS_CONTEXT, returns 503 AI_NOT_CONFIGURED, and saves manual metadata via PATCH', async () => {
    const unauth = await postGenerate(
      new NextRequest('http://localhost:3000/api/ai/generate', {
        method: 'POST',
        headers: { host: 'localhost:3000', origin: 'http://localhost:3000' },
        body: JSON.stringify({ projectId: crypto.randomUUID() }),
      })
    );
    expect(unauth.status).toBe(401);

    const token = await createSessionToken(sessionSecret, 3600);
    const headers = {
      host: 'localhost:3000',
      origin: 'http://localhost:3000',
      cookie: `${SESSION_COOKIE_NAME}=${token}`,
      'content-type': 'application/json',
    };

    // Create project without script or notes -> 422 NEEDS_CONTEXT
    const noCtxProj = await importProjectWithVideo({
      buffer: makeMp4Buf('route-noctx'),
      originalFilename: 'clip1.mp4',
      declaredSizeBytes: 64,
    });

    const missingCtxRes = await postAnalyze(
      new NextRequest('http://localhost:3000/api/ai/analyze', {
        method: 'POST',
        headers,
        body: JSON.stringify({ projectId: noCtxProj.id }),
      })
    );
    expect(missingCtxRes.status).toBe(422);
    expect((await missingCtxRes.json()).error.code).toBe('NEEDS_CONTEXT');

    // Create project WITH script but missing GEMINI_API_KEY -> 503 AI_NOT_CONFIGURED
    const withCtxProj = await importProjectWithVideo({
      buffer: makeMp4Buf('route-withctx'),
      originalFilename: 'clip2.mp4',
      declaredSizeBytes: 64,
      scriptText: 'How black holes evaporate via Hawking radiation.',
      scriptSource: 'manual',
    });

    const noKeyRes = await postGenerate(
      new NextRequest('http://localhost:3000/api/ai/generate', {
        method: 'POST',
        headers,
        body: JSON.stringify({ projectId: withCtxProj.id }),
      })
    );
    expect(noKeyRes.status).toBe(503);
    expect((await noKeyRes.json()).error.code).toBe('AI_NOT_CONFIGURED');

    const badRegen = await postRegenerate(
      new NextRequest('http://localhost:3000/api/ai/regenerate', {
        method: 'POST',
        headers,
        body: JSON.stringify({ projectId: withCtxProj.id, fieldName: 'notAField' }),
      })
    );
    expect(badRegen.status).toBe(400);

    // Manual metadata editing works even without GEMINI_API_KEY
    const patchRes = await patchMetadata(
      new NextRequest(`http://localhost:3000/api/projects/${withCtxProj.id}/metadata`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify({
          selectedTitle: 'Hawking Radiation Explained',
          shortDescription: 'Black holes slowly shrink.',
          hashtags: ['Physics', 'BlackHoles'],
        }),
      }),
      { params: Promise.resolve({ id: withCtxProj.id }) }
    );
    expect(patchRes.status).toBe(200);
    const patched = (await patchRes.json()).data.project;
    expect(patched.metadata.selected_title).toBe('Hawking Radiation Explained');
    expect(patched.metadata.hashtags).toContain('#Shorts');
  });
});
