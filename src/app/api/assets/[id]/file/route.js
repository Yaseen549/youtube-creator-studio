import { Readable } from 'node:stream';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOwnerSession } from '@/services/security/session';
import { getAssetById } from '@/services/assets/assetService';
import {
  createStoredFileStream,
  statStoredFile,
} from '@/services/storage/storageService';

const uuidSchema = z.string().uuid('Invalid asset identifier.');

export async function GET(request, { params }) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) return auth.response;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'INVALID_ID', message: 'Asset not found.' } },
      { status: 400 }
    );
  }

  const asset = getAssetById(id);
  if (!asset || !asset.storage_path) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'NOT_FOUND', message: 'Asset not found.' } },
      { status: 404 }
    );
  }

  let stats;
  try {
    stats = await statStoredFile(asset.storage_path);
  } catch {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'FILE_MISSING', message: 'Stored thumbnail file is missing.' } },
      { status: 404 }
    );
  }

  const download = request.nextUrl.searchParams.get('download') === '1';
  const safeName = (asset.original_filename || asset.stored_filename || 'thumbnail.png').replace(
    /[^A-Za-z0-9._-]/g,
    '_'
  );

  const nodeStream = createStoredFileStream(asset.storage_path);
  const webStream = Readable.toWeb(nodeStream);

  return new NextResponse(webStream, {
    status: 200,
    headers: {
      'Content-Type': asset.mime_type || 'image/png',
      'Content-Length': String(stats.size),
      'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${safeName}"`,
      'Cache-Control': 'no-store',
    },
  });
}
