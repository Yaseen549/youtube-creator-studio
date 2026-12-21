import { getIntegrationReadiness, getServerEnv } from '@/lib/env';
import { getProjectById } from '@/services/projects/projectService';
import { getYouTubeConnectionStatus } from '@/services/youtube/channelService';
import { CreateStudioClient } from '@/components/create/CreateStudioClient';

export const dynamic = 'force-dynamic';

export default async function CreateVideoPage({ searchParams }) {
  const params = await searchParams;
  const projectId = typeof params?.projectId === 'string' ? params.projectId : null;
  const readiness = getIntegrationReadiness();
  const env = getServerEnv();

  let initialProject = null;
  let youtubeStatus = {
    connected: false,
    hasUploadPermission: false,
    channel: null,
  };

  try {
    if (projectId) {
      initialProject = getProjectById(projectId);
    }
    youtubeStatus = await getYouTubeConnectionStatus({ verifyLive: false });
  } catch {
    // Non-fatal fallback
  }

  return (
    <CreateStudioClient
      initialProject={initialProject}
      aiConfigured={readiness.ai.configured}
      imageProviderConfigured={readiness.image.configured}
      youtubeStatus={youtubeStatus}
      defaultTimezone={env.DEFAULT_TIMEZONE}
    />
  );
}
