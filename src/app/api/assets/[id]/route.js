import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOwnerSession } from '@/services/security/session';
import {
  AssetNotFoundError,
  deleteProjectAsset,
  getAssetById,
  setActiveThumbnail,
} from '@/services/assets/assetService';
import { getProjectById } from '@/services/projects/projectService';

const uuidSchema = z.string().uuid('Invalid asset identifier.');

export async function PATCH(request, { params }) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) return auth.response;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'INVALID_ID', message: 'Thumbnail not found.' } },
      { status: 400 }
    );
  }

  const asset = getAssetById(id);
  if (!asset) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'NOT_FOUND', message: 'Thumbnail not found.' } },
      { status: 404 }
    );
  }

  try {
    const updatedAsset = setActiveThumbnail(asset.project_id, asset.id);
    const project = getProjectById(asset.project_id);
    return NextResponse.json(
      { ok: true, data: { asset: updatedAsset, project }, error: null },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    if (error instanceof AssetNotFoundError) {
      return NextResponse.json(
        { ok: false, data: null, error: { code: error.code, message: error.message } },
        { status: 404 }
      );
    }
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'UPDATE_FAILED', message: 'Could not select thumbnail.' } },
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
      { ok: false, data: null, error: { code: 'INVALID_ID', message: 'Thumbnail not found.' } },
      { status: 400 }
    );
  }

  const existing = getAssetById(id);
  if (!existing) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'NOT_FOUND', message: 'Thumbnail not found.' } },
      { status: 404 }
    );
  }

  try {
    await deleteProjectAsset(id);
    const project = getProjectById(existing.project_id);
    return NextResponse.json(
      { ok: true, data: { deleted: true, project }, error: null },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'DELETE_FAILED', message: 'Could not delete thumbnail.' } },
      { status: 500 }
    );
  }
}
