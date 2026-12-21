import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOwnerSession } from '@/services/security/session';
import {
  deleteProject,
  getProjectById,
  replaceProjectVideo,
  updateProjectDetails,
} from '@/services/projects/projectService';
import { VideoStorageValidationError } from '@/services/storage/videoStorage';

const uuidSchema = z.string().uuid('Invalid project identifier.');

const patchSchema = z.object({
  title: z.string().trim().min(1).max(150).optional(),
  videoFormat: z.enum(['shorts', 'standard', 'square']).optional(),
  scriptText: z.string().max(100000).nullable().optional(),
  scriptSource: z.enum(['manual', 'file', 'none']).optional(),
  scriptFilename: z.string().max(255).nullable().optional(),
  userContext: z.string().max(10000).nullable().optional(),
});

export async function GET(request, { params }) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) return auth.response;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'INVALID_ID', message: 'Project not found.' } },
      { status: 400 }
    );
  }

  try {
    const project = getProjectById(id);
    if (!project) {
      return NextResponse.json(
        { ok: false, data: null, error: { code: 'NOT_FOUND', message: 'Project not found.' } },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { ok: true, data: { project }, error: null },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'LOAD_FAILED', message: 'Could not load project.' } },
      { status: 500 }
    );
  }
}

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

  const contentType = request.headers.get('content-type') || '';

  if (contentType.includes('multipart/form-data')) {
    let formData;
    try {
      formData = await request.formData();
    } catch {
      return NextResponse.json(
        { ok: false, data: null, error: { code: 'INVALID_FORM', message: 'Invalid upload request.' } },
        { status: 400 }
      );
    }

    const file = formData.get('file');
    if (file && typeof file.stream === 'function') {
      try {
        const replaced = await replaceProjectVideo({
          projectId: id,
          file,
          originalFilename: file.name || 'video.mp4',
          mimeType: file.type || 'video/mp4',
          declaredSizeBytes: file.size,
          browserSpecs: {
            width: Number(formData.get('browserWidth') || 0) || null,
            height: Number(formData.get('browserHeight') || 0) || null,
            durationSeconds: Number(formData.get('browserDuration') || 0) || null,
          },
        });

        if (!replaced) {
          return NextResponse.json(
            { ok: false, data: null, error: { code: 'NOT_FOUND', message: 'Project not found.' } },
            { status: 404 }
          );
        }

        const title = formData.get('title') ? String(formData.get('title')).trim() : undefined;
        const scriptText = formData.has('scriptText')
          ? String(formData.get('scriptText') || '')
          : undefined;
        const scriptSource = formData.get('scriptSource')
          ? String(formData.get('scriptSource'))
          : undefined;
        const userContext = formData.has('userContext')
          ? String(formData.get('userContext') || '')
          : undefined;

        const updated =
          title || scriptText !== undefined || userContext !== undefined
            ? updateProjectDetails(id, { title, scriptText, scriptSource, userContext })
            : replaced;

        return NextResponse.json(
          { ok: true, data: { project: updated }, error: null },
          { headers: { 'Cache-Control': 'no-store' } }
        );
      } catch (error) {
        if (error instanceof VideoStorageValidationError) {
          return NextResponse.json(
            { ok: false, data: null, error: { code: error.code, message: error.message } },
            { status: 400 }
          );
        }
        return NextResponse.json(
          {
            ok: false,
            data: null,
            error: { code: 'UPDATE_FAILED', message: error.message || 'Could not replace video.' },
          },
          { status: 500 }
        );
      }
    }
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'INVALID_BODY', message: 'Invalid update request.' } },
      { status: 400 }
    );
  }

  const parsed = patchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'VALIDATION_ERROR',
          message: parsed.error.issues[0]?.message || 'Invalid project updates.',
        },
      },
      { status: 400 }
    );
  }

  try {
    const updated = updateProjectDetails(id, parsed.data);
    if (!updated) {
      return NextResponse.json(
        { ok: false, data: null, error: { code: 'NOT_FOUND', message: 'Project not found.' } },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { ok: true, data: { project: updated }, error: null },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'UPDATE_FAILED', message: 'Could not save changes.' } },
      { status: 500 }
    );
  }
}

export async function DELETE(request, { params }) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) return auth.response;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'INVALID_ID', message: 'Project not found.' } },
      { status: 400 }
    );
  }

  try {
    const removed = await deleteProject(id);
    if (!removed) {
      return NextResponse.json(
        { ok: false, data: null, error: { code: 'NOT_FOUND', message: 'Project not found.' } },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { ok: true, data: { deleted: true }, error: null },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'DELETE_FAILED', message: 'Could not remove project.' } },
      { status: 500 }
    );
  }
}
