import { getIntegrationReadiness, getServerEnv } from '@/lib/env';
import {
  getYouTubeConnectionStatus,
  listYouTubeCategories,
} from '@/services/youtube/channelService';
import { DirectPublishClient } from '@/components/publish/DirectPublishClient';

export const dynamic = 'force-dynamic';

export default async function PublishPage() {
  const readiness = getIntegrationReadiness();
  const env = getServerEnv();

  let youtubeStatus = {
    connected: false,
    hasUploadPermission: false,
    status: 'disconnected',
    channel: null,
  };
  let categoriesResult = { source: 'default', categories: [] };

  try {
    youtubeStatus = await getYouTubeConnectionStatus({ verifyLive: false });
    categoriesResult = await listYouTubeCategories();
  } catch {
    // Graceful empty fallback if studio is not fully configured yet
  }

  return (
    <DirectPublishClient
      initialYouTubeStatus={youtubeStatus}
      categories={categoriesResult.categories}
      aiConfigured={readiness.ai.configured}
      imageProviderConfigured={readiness.image.configured}
      defaultTimezone={env.DEFAULT_TIMEZONE}
      maxVideoSizeMb={env.MAX_VIDEO_SIZE_MB}
    />
  );
}
