import { NextResponse } from 'next/server';
import { getIntegrationReadiness } from '@/lib/env';
import { requireOwnerSession } from '@/services/security/session';
import { getYouTubeConnectionStatus } from '@/services/youtube/channelService';

export async function GET(request) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) {
    return auth.response;
  }

  const readiness = getIntegrationReadiness();
  let ytStatus = {
    oauthConfigured: readiness.youtube.oauthConfigured,
    connected: false,
    status: 'disconnected',
    channel: null,
  };

  try {
    ytStatus = await getYouTubeConnectionStatus({ verifyLive: false });
  } catch {
    // Keep non-fatal fallback if database is not yet initialized
  }

  let youtubeLabel = 'Setup needed';
  let youtubeSummary = 'Finish setting up your YouTube connection using the setup guide.';
  if (ytStatus.connected && ytStatus.channel) {
    youtubeLabel = ytStatus.hasUploadPermission ? 'Connected' : 'Permission upgrade needed';
    youtubeSummary = ytStatus.hasUploadPermission
      ? `Connected to ${ytStatus.channel.channelTitle} with publishing access.`
      : `Connected to ${ytStatus.channel.channelTitle} (read-only). Reconnect to enable video publishing.`;
  } else if (ytStatus.status === 'expired' || ytStatus.status === 'error') {
    youtubeLabel = 'Needs attention';
    youtubeSummary = 'Your YouTube connection needs to be reconnected.';
  } else if (ytStatus.oauthConfigured) {
    youtubeLabel = 'Ready to connect';
    youtubeSummary = 'Connect your YouTube channel to enable metadata sync and publishing.';
  }

  return NextResponse.json(
    {
      ok: true,
      data: {
        connections: [
          {
            id: 'storage',
            name: 'Local Library & Video Storage',
            ready: readiness.database.configured && readiness.storage.configured,
            status:
              readiness.database.configured && readiness.storage.configured
                ? 'Active'
                : 'Setup needed',
            summary:
              readiness.database.configured && readiness.storage.configured
                ? 'Saved projects, scripts, and imported videos are stored locally on this server.'
                : 'Local storage needs setup.',
          },
          {
            id: 'ai',
            name: 'AI Assistant',
            ready: readiness.ai.configured,
            status: readiness.ai.configured ? 'Ready' : 'AI setup required',
            summary: readiness.ai.configured
              ? 'AI video detail generation is ready.'
              : 'AI setup required to generate titles, descriptions, and tags automatically.',
          },
          {
            id: 'youtube',
            name: 'YouTube Account',
            ready: ytStatus.connected,
            oauthConfigured: ytStatus.oauthConfigured,
            status: youtubeLabel,
            summary: youtubeSummary,
            channel: ytStatus.channel,
          },
          {
            id: 'image',
            name: 'AI Thumbnail Image Generator',
            ready: readiness.image.configured,
            status: 'Not connected yet',
            summary:
              'Manual thumbnail upload, preview, and validation are supported. AI image generation stays off until configured.',
          },
        ],
      },
      error: null,
    },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
