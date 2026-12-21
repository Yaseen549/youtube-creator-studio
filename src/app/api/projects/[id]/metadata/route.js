import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOwnerSession } from '@/services/security/session';
import {
  ProjectNotFoundError,
  saveManualMetadataEdits,
} from '@/services/ai/metadataService';

const uuidSchema = z.string().uuid('Invalid project identifier.');

const metadataPatchSchema = z.object({
  selectedTitle: z.string().max(100).optional(),
  titleOptions: z.array(z.string().max(100)).max(6).optional(),
  shortDescription: z.string().max(500).optional(),
  longDescription: z.string().max(5000).optional(),
  hashtags: z.array(z.string().max(64)).max(15).optional(),
  searchTags: z.array(z.string().max(100)).max(50).optional(),
  suggestedCategory: z
    .object({
      id: z.string().min(1),
      name: z.string().min(1),
    })
    .optional(),
  suggestedPlaylistName: z.string().max(200).optional(),
  thumbnailText: z.string().max(80).optional(),
  thumbnailConcept: z.string().max(2000).optional(),
  suggestedPinnedComment: z.string().max(2000).optional(),
  chapters: z
    .array(
      z.object({
        timestamp: z.string().min(1),
        title: z.string().min(1),
      })
    )
    .optional(),
  madeForKids: z.boolean().optional(),
});

export async function PATCH(request, { params }) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) return auth.response;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'INVALID_ID', message: 'Project not found.' } },
      { status: 400 }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'INVALID_BODY', message: 'Invalid metadata payload.' } },
      { status: 400 }
    );
  }

  const parsed = metadataPatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message || 'Please check the metadata fields.',
        },
      },
      { status: 400 }
    );
  }

  try {
    const project = saveManualMetadataEdits({
      projectId: id,
      updates: parsed.data,
    });
    return NextResponse.json(
      { ok: true, data: { project }, error: null },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    if (error instanceof ProjectNotFoundError) {
      return NextResponse.json(
        { ok: false, data: null, error: { code: error.code, message: error.message } },
        { status: 404 }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: { code: 'METADATA_SAVE_FAILED', message: 'Could not save metadata changes.' },
      },
      { status: 500 }
    );
  }
}
