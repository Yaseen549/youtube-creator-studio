import { NextResponse } from 'next/server';
import { requireOwnerSession } from '@/services/security/session';
import {
  getPublishingJobById,
  PublishingError,
  refreshPublishingJobStatus,
} from '@/services/youtube/publishingService';

export async function GET(request, context) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) {
    return auth.response;
  }

  const { id } = await context.params;
  const refreshParam = request.nextUrl.searchParams.get('refresh');
  const shouldRefresh = refreshParam === '1' || refreshParam === 'true';

  try {
    const job = shouldRefresh
      ? await refreshPublishingJobStatus(id)
      : getPublishingJobById(id);

    if (!job) {
      return NextResponse.json(
        {
          ok: false,
          data: null,
          error: {
            code: 'JOB_NOT_FOUND',
            message: 'Publishing record could not be found.',
          },
        },
        { status: 404, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json(
      { ok: true, data: { job }, error: null },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    if (error instanceof PublishingError) {
      return NextResponse.json(
        {
          ok: false,
          data: null,
          error: {
            code: error.code,
            message: error.message,
          },
        },
        { status: error.status || 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'JOB_LOAD_FAILED',
          message: 'Could not check upload progress right now.',
        },
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
