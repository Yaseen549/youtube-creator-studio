import { getIntegrationReadiness } from '@/lib/env';
import { getYouTubeConnectionStatus } from '@/services/youtube/channelService';
import { GoogleCloudSetupGuideClient } from '@/components/integrations/GoogleCloudSetupGuideClient';

export const dynamic = 'force-dynamic';

export default async function YouTubeSetupGuidePage() {
  const readiness = getIntegrationReadiness();
  let channelConnected = false;

  try {
    const status = await getYouTubeConnectionStatus({ verifyLive: false });
    channelConnected = Boolean(status?.connected);
  } catch {
    channelConnected = false;
  }

  return (
    <GoogleCloudSetupGuideClient
      serverReadiness={{
        oauthConfigured: readiness.youtube.oauthConfigured,
        apiKeyConfigured: readiness.youtube.apiKeyConfigured,
        channelConnected,
      }}
    />
  );
}
