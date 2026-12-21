import { NextResponse } from 'next/server';
import { requireOwnerSession } from '@/services/security/session';
import { getYouTubeConnectionStatus } from '@/services/youtube/channelService';
import {
  YouTubeOAuthError,
  YouTubeOAuthNotConfiguredError,
} from '@/services/youtube/oauthService';

export async function GET(request) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) {
    return auth.response;
  }

  const verifyParam = request.nextUrl.searchParams.get('verify');
  const verifyLive = verifyParam === '1' || verifyParam === 'true';

  try {
    const status = await getYouTubeConnectionStatus({ verifyLive });
    return NextResponse.json(
      {
        ok: true,
        data: status,
        error: null,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    if (error instanceof YouTubeOAuthNotConfiguredError) {
      return NextResponse.json(
        {
          ok: false,
          data: null,
          error: {
            code: error.code,
            message: 'YouTube connection setup is incomplete.',
          },
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (error instanceof YouTubeOAuthError) {
      return NextResponse.json(
        {
          ok: false,
          data: null,
          error: {
            code: error.code,
            message: error.message,
          },
        },
        { status: error.status || 502, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'YOUTUBE_STATUS_FAILED',
          message: 'Could not check your YouTube connection status right now.',
        },
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
