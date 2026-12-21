import { Inter } from 'next/font/google';
import '@/styles/globals.css';
import { STUDIO_DEFAULTS } from '@/lib/constants';
import { getIntegrationReadiness } from '@/lib/env';
import { getDashboardOverview } from '@/services/projects/projectService';
import { ToastProvider } from '@/components/ui/Toast';
import { AppShell } from '@/components/layout/AppShell';

const inter = Inter({ subsets: ['latin'] });

export const metadata = {
  title: 'Creator Studio',
  description: 'Open-source AI-powered YouTube video preparation and publishing workspace.',
};

export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }) {
  const readiness = getIntegrationReadiness();
  const studioName = readiness.defaults.studioName || STUDIO_DEFAULTS.name;
  let channelConnected = false;
  let channelLabel = STUDIO_DEFAULTS.defaultChannelLabel;
  let channelHandle = '';

  try {
    const overview = await getDashboardOverview();
    if (overview.channel?.connected) {
      channelConnected = true;
      channelLabel = overview.channel.channelTitle || channelLabel;
      channelHandle = overview.channel.channelHandle || '';
    }
  } catch {
    // Fallback cleanly before database connection is configured
  }

  return (
    <html lang="en">
      <body className={inter.className}>
        <ToastProvider>
          <AppShell
            authMode={readiness.phase1.mode}
            studioName={studioName}
            channelConnected={channelConnected}
            channelLabel={channelLabel}
            channelHandle={channelHandle}
          >
            {children}
          </AppShell>
        </ToastProvider>
      </body>
    </html>
  );
}
