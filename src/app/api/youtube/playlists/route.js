import { NextResponse } from 'next/server';
import { requireOwnerSession } from '@/services/security/session';
import { listConnectedChannelPlaylists } from '@/services/youtube/channelService';
import {
  YouTubeOAuthError,
  YouTubeOAuthNotConfiguredError,
  YouTubeTokenExpiredError,
} from '@/services/youtube/oauthService';

export async function GET(request) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) {
    return auth.response;
  }

  try {
    const playlists = await listConnectedChannelPlaylists();
    return NextResponse.json(
      {
        ok: true,
        data: { playlists },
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
            message: 'YouTube connection setup is required before loading playlists.',
          },
        },
        { status: 503, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (error instanceof YouTubeTokenExpiredError) {
      return NextResponse.json(
        {
          ok: false,
          data: null,
          error: {
            code: error.code,
            message: error.message,
          },
        },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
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
        { status: error.status || 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'PLAYLISTS_LOAD_FAILED',
          message: 'Could not load playlists from your YouTube channel right now.',
        },
      },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
