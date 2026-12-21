import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOwnerSession } from '@/services/security/session';
import {
  AssetNotFoundError,
  ThumbnailValidationError,
  uploadProjectThumbnail,
} from '@/services/assets/assetService';
import { getProjectById } from '@/services/projects/projectService';

const uuidSchema = z.string().uuid('Invalid project identifier.');

export async function POST(request) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) return auth.response;

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'INVALID_FORM', message: 'Could not read thumbnail upload.' } },
      { status: 400 }
    );
  }

  const projectId = String(formData.get('projectId') || '');
  const file = formData.get('file');

  if (!uuidSchema.safeParse(projectId).success) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'INVALID_PROJECT_ID', message: 'Please save your project first before attaching a thumbnail.' } },
      { status: 400 }
    );
  }

  if (!file || typeof file.arrayBuffer !== 'function') {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'MISSING_FILE', message: 'Please choose a JPG or PNG thumbnail image.' } },
      { status: 400 }
    );
  }

  try {
    const buffer = Buffer.from(await file.arrayBuffer());
    const result = await uploadProjectThumbnail({
      projectId,
      buffer,
      originalFilename: file.name || 'thumbnail.png',
    });

    const project = getProjectById(projectId);

    return NextResponse.json(
      {
        ok: true,
        data: {
          asset: result.asset,
          validation: result.validation,
          project,
        },
        error: null,
      },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    if (error instanceof AssetNotFoundError) {
      return NextResponse.json(
        { ok: false, data: null, error: { code: error.code, message: 'Project not found.' } },
        { status: 404 }
      );
    }
    if (error instanceof ThumbnailValidationError) {
      return NextResponse.json(
        { ok: false, data: null, error: { code: error.code, message: error.message } },
        { status: 400 }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: { code: 'THUMBNAIL_UPLOAD_FAILED', message: 'Could not save thumbnail — please try again.' },
      },
      { status: 500 }
    );
  }
}
