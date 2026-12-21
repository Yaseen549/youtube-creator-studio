import { NextResponse } from 'next/server';
import { requireOwnerSession } from '@/services/security/session';
import { listPublishingHistory } from '@/services/youtube/publishingService';

export async function GET(request) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) {
    return auth.response;
  }

  const { searchParams } = request.nextUrl;
  const status = searchParams.get('status') || 'all';
  const date = searchParams.get('date') || '';
  const search = searchParams.get('search') || '';

  try {
    const items = listPublishingHistory({ status, date, search });
    return NextResponse.json(
      { ok: true, data: { items }, error: null },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'HISTORY_LOAD_FAILED',
          message: 'Could not load publishing history right now.',
        },
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
