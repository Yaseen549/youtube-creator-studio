import { Readable } from 'node:stream';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOwnerSession } from '@/services/security/session';
import {
  createStoredFileStream,
  statStoredFile,
} from '@/services/storage/storageService';
import { getVideoRecordById } from '@/services/videos/videoService';

const uuidSchema = z.string().uuid('Invalid video identifier.');

export async function GET(request, { params }) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) return auth.response;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'INVALID_ID', message: 'Video not found.' } },
      { status: 400 }
    );
  }

  const video = await getVideoRecordById(id);
  if (!video || !video.storage_path) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'NOT_FOUND', message: 'Video file not found.' } },
      { status: 404 }
    );
  }

  let stats;
  try {
    stats = await statStoredFile(video.storage_path);
  } catch {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: { code: 'FILE_MISSING', message: 'The stored video file could not be found on disk.' },
      },
      { status: 404 }
    );
  }

  const fileSize = stats.size;
  const rangeHeader = request.headers.get('range');

  if (rangeHeader) {
    const match = /bytes=(\d+)-(\d*)/.exec(rangeHeader);
    if (!match) {
      return new NextResponse(null, { status: 416 });
    }
    const start = Number(match[1]);
    const end = match[2] ? Math.min(Number(match[2]), fileSize - 1) : fileSize - 1;

    if (!Number.isFinite(start) || start < 0 || start >= fileSize || end < start) {
      return new NextResponse(null, {
        status: 416,
        headers: { 'Content-Range': `bytes */${fileSize}` },
      });
    }

    const chunkSize = end - start + 1;
    const nodeStream = createStoredFileStream(video.storage_path, { start, end });
    const webStream = Readable.toWeb(nodeStream);

    return new NextResponse(webStream, {
      status: 206,
      headers: {
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(chunkSize),
        'Content-Type': video.mime_type || 'video/mp4',
        'Cache-Control': 'no-store',
      },
    });
  }

  const nodeStream = createStoredFileStream(video.storage_path);
  const webStream = Readable.toWeb(nodeStream);

  return new NextResponse(webStream, {
    status: 200,
    headers: {
      'Accept-Ranges': 'bytes',
      'Content-Length': String(fileSize),
      'Content-Type': video.mime_type || 'video/mp4',
      'Cache-Control': 'no-store',
    },
  });
}
