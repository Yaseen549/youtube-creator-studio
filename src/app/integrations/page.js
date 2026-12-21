import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { getIntegrationReadiness } from '@/lib/env';
import { getYouTubeConnectionStatus } from '@/services/youtube/channelService';
import { Badge } from '@/components/ui/Badge';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card';
import { YouTubeConnectionCard } from '@/components/integrations/YouTubeConnectionCard';

export const dynamic = 'force-dynamic';

export default async function IntegrationsPage({ searchParams }) {
  const resolvedSearchParams = (await searchParams) || {};
  const readiness = getIntegrationReadiness();

  let youtubeStatus = {
    oauthConfigured: readiness.youtube.oauthConfigured,
    apiKeyConfigured: readiness.youtube.apiKeyConfigured,
    connected: false,
    status: 'disconnected',
    channel: null,
  };

  try {
    youtubeStatus = await getYouTubeConnectionStatus({ verifyLive: false });
  } catch {
    // Keep non-fatal fallback if database is initializing
  }

  let callbackBanner = null;
  if (resolvedSearchParams.youtube === 'connected') {
    callbackBanner = { type: 'connected' };
  } else if (resolvedSearchParams.youtube === 'error') {
    callbackBanner = {
      type: 'error',
      reason:
        typeof resolvedSearchParams.reason === 'string'
          ? resolvedSearchParams.reason
          : 'connection_failed',
    };
  }

  const supportCards = [
    {
      name: 'Local Library & Video Storage',
      connected: readiness.database.configured && readiness.storage.configured,
      statusText:
        readiness.database.configured && readiness.storage.configured
          ? 'Active'
          : 'Local storage needs setup',
      description:
        'Saves your video library, scripts, drafts, thumbnails, and imported MP4 files locally on this server.',
      note: 'Works immediately with zero external accounts required.',
    },
    {
      name: 'AI Assistant',
      connected: readiness.ai.configured,
      statusText: readiness.ai.configured ? 'Ready' : 'AI setup required',
      description:
        'Analyses your video script and details to draft titles, descriptions, hashtags, search tags, and thumbnail ideas.',
      note: 'Your AI credentials stay strictly on the server and are never sent to the browser.',
    },
    {
      name: 'AI Thumbnail Image Generator',
      connected: readiness.image.configured,
      statusText: 'Not connected yet',
      description:
        'Optional image generator for creating thumbnail artwork automatically. Upload your own JPG or PNG thumbnails in the meantime.',
      note: 'Kept off until an image provider is selected and configured.',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
            Integrations
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Manage your YouTube channel connection, AI assistant, and local workspace readiness.
          </p>
        </div>
        <Link
          href="/integrations/youtube/setup"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-red-600 hover:text-red-700"
        >
          How to connect YouTube
          <ArrowRight className="h-4 w-4" />
        </Link>
      </div>

      <div className="grid gap-5 md:grid-cols-2">
        <YouTubeConnectionCard
          initialStatus={youtubeStatus}
          callbackBanner={callbackBanner}
        />

        {supportCards.map((item) => (
          <Card key={item.name}>
            <CardHeader className="flex flex-row items-start justify-between gap-4">
              <div>
                <CardTitle>{item.name}</CardTitle>
                <CardDescription>{item.description}</CardDescription>
              </div>
              <Badge tone={item.connected ? 'Connected' : 'Neutral'}>
                {item.statusText}
              </Badge>
            </CardHeader>
            <CardContent>
              <p className="text-xs text-zinc-500">{item.note}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
