import { NextResponse } from 'next/server';
import { requireOwnerSession } from '@/services/security/session';
import { listYouTubeCategories } from '@/services/youtube/channelService';

export async function GET(request) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) {
    return auth.response;
  }

  const rawRegion = (request.nextUrl.searchParams.get('region') || 'US').trim().toUpperCase();
  const regionCode = /^[A-Z]{2}$/.test(rawRegion) ? rawRegion : 'US';

  try {
    const result = await listYouTubeCategories({ regionCode });
    return NextResponse.json(
      {
        ok: true,
        data: {
          regionCode,
          source: result.source,
          categories: result.categories,
        },
        error: null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'CATEGORIES_LOAD_FAILED',
          message: 'Could not load YouTube categories right now.',
        },
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
