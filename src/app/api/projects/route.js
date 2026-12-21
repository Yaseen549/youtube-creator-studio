import { NextResponse } from 'next/server';
import { requireOwnerSession } from '@/services/security/session';
import {
  DuplicateVideoError,
  importProjectWithVideo,
  listProjects,
} from '@/services/projects/projectService';
import { VideoStorageValidationError } from '@/services/storage/videoStorage';

export async function GET(request) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) {
    return auth.response;
  }

  const { searchParams } = request.nextUrl;
  const search = searchParams.get('search') || '';
  const format = searchParams.get('format') || 'all';
  const status = searchParams.get('status') || 'all';
  const sort = searchParams.get('sort') || 'newest';

  try {
    const items = listProjects({ search, format, status, sort });
    return NextResponse.json(
      { ok: true, data: { items }, error: null },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: { code: 'PROJECTS_LOAD_FAILED', message: 'Could not load saved projects.' },
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

export async function POST(request) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) {
    return auth.response;
  }

  const contentType = request.headers.get('content-type') || '';
  if (!contentType.includes('multipart/form-data')) {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'INVALID_CONTENT_TYPE',
          message: 'Please submit the video file to import it to your library.',
        },
      },
      { status: 400 }
    );
  }

  let formData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: { code: 'INVALID_FORM', message: 'Could not read uploaded video data.' },
      },
      { status: 400 }
    );
  }

  const file = formData.get('file');
  if (!file || typeof file.stream !== 'function') {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: { code: 'MISSING_FILE', message: 'Please select an MP4 video file to import.' },
      },
      { status: 400 }
    );
  }

  const title = String(formData.get('title') || '').trim();
  const scriptText = formData.get('scriptText') ? String(formData.get('scriptText')) : null;
  const scriptSource = String(formData.get('scriptSource') || 'none');
  const scriptFilename = formData.get('scriptFilename')
    ? String(formData.get('scriptFilename'))
    : null;
  const userContext = formData.get('userContext') ? String(formData.get('userContext')) : null;
  const allowDuplicate = String(formData.get('allowDuplicate') || 'false') === 'true';

  const browserWidth = Number(formData.get('browserWidth') || 0) || null;
  const browserHeight = Number(formData.get('browserHeight') || 0) || null;
  const browserDuration = Number(formData.get('browserDuration') || 0) || null;

  try {
    const project = await importProjectWithVideo({
      file,
      originalFilename: file.name || 'video.mp4',
      mimeType: file.type || 'video/mp4',
      declaredSizeBytes: file.size,
      browserSpecs: {
        width: browserWidth,
        height: browserHeight,
        durationSeconds: browserDuration,
      },
      title,
      scriptText,
      scriptSource,
      scriptFilename,
      userContext,
      allowDuplicate,
    });

    return NextResponse.json(
      { ok: true, data: { project }, error: null },
      { status: 201, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    if (error instanceof DuplicateVideoError) {
      return NextResponse.json(
        {
          ok: false,
          data: { existingProject: error.existingProject },
          error: { code: error.code, message: error.message },
        },
        { status: 409, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (error instanceof VideoStorageValidationError) {
      return NextResponse.json(
        {
          ok: false,
          data: null,
          error: { code: error.code, message: error.message },
        },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'PROJECT_CREATE_FAILED',
          message: error.message || 'Could not import this video.',
        },
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
