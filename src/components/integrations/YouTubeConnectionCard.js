'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ExternalLink,
  Link2Off,
  RefreshCw,
  ShieldCheck,
  Users,
  Video,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';

const CALLBACK_ERROR_MESSAGES = {
  cancelled: 'You cancelled the YouTube sign-in before approving access. You can try connecting again anytime.',
  state_invalid: 'Your sign-in session timed out before finishing. Click Connect YouTube to try again.',
  missing_code: 'Google did not return a sign-in confirmation code. Please try connecting again.',
  no_channel: 'No YouTube channel was found on the Google account you picked. Try connecting with the Google account that owns your channel.',
  token_exchange_failed: 'Could not finish linking your Google account. Double-check your setup guide settings and try again.',
  missing_refresh_token: 'Google did not grant offline access for staying connected. Remove Creator Studio in your Google Account permissions and connect again.',
  quota_exceeded: 'Daily publishing or lookup limit reached on YouTube. Please wait a little while and try again.',
  not_configured: 'YouTube setup is incomplete on this studio. Follow the setup guide first, then try connecting again.',
  rate_limited: 'Too many connection attempts in a short time. Please wait a few minutes and try again.',
  connection_failed: 'Something went wrong while connecting your YouTube channel. Please try again.',
};

function YouTubeLogo({ className = 'h-7 w-7' }) {
  return (
    <svg
      viewBox="0 0 28 20"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      <path
        d="M27.4 3.1a3.5 3.5 0 0 0-2.46-2.48C22.77 0 14 0 14 0S5.23 0 3.06.62A3.5 3.5 0 0 0 .6 3.1C0 5.3 0 10 0 10s0 4.7.6 6.9a3.5 3.5 0 0 0 2.46 2.48C5.23 20 14 20 14 20s8.77 0 10.94-.62a3.5 3.5 0 0 0 2.46-2.48C28 14.7 28 10 28 10s0-4.7-.6-6.9Z"
        fill="#FF0000"
      />
      <path d="M11.2 14.25 18.45 10 11.2 5.75v8.5Z" fill="#FFFFFF" />
    </svg>
  );
}

function formatCompactCount(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) {
    return null;
  }
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(
    Number(value)
  );
}

export function YouTubeConnectionCard({
  initialStatus,
  callbackBanner = null,
}) {
  const router = useRouter();
  const [statusData, setStatusData] = useState(initialStatus);
  const [connecting, setConnecting] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [confirmDisconnectOpen, setConfirmDisconnectOpen] = useState(false);
  const [feedback, setFeedback] = useState(() => {
    if (!callbackBanner) return null;
    if (callbackBanner.type === 'connected') {
      return {
        tone: 'success',
        message: 'Your YouTube channel is now connected cleanly to Creator Studio.',
      };
    }
    if (callbackBanner.type === 'error') {
      return {
        tone: 'error',
        message:
          CALLBACK_ERROR_MESSAGES[callbackBanner.reason] ||
          CALLBACK_ERROR_MESSAGES.connection_failed,
      };
    }
    return null;
  });

  const channel = statusData?.channel || null;
  const isConnected = Boolean(statusData?.connected && channel);
  const canPublish = Boolean(isConnected && (statusData?.hasUploadPermission ?? channel?.hasUploadPermission));
  const needsUpgrade = isConnected && !canPublish;
  const needsReconnect =
    !isConnected && (statusData?.status === 'expired' || statusData?.status === 'error');
  const setupReady = Boolean(statusData?.oauthConfigured);

  let badgeTone = 'Neutral';
  let badgeText = 'Not connected yet';
  if (canPublish) {
    badgeTone = 'Connected';
    badgeText = 'Connected';
  } else if (needsUpgrade) {
    badgeTone = 'Scheduled';
    badgeText = 'Permission upgrade needed';
  } else if (needsReconnect) {
    badgeTone = 'Failed';
    badgeText = 'Needs reconnect';
  } else if (!setupReady) {
    badgeTone = 'Neutral';
    badgeText = 'Setup needed';
  }

  async function handleConnect() {
    setConnecting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/youtube/oauth/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const json = await res.json();
      if (!res.ok || !json?.ok || !json?.data?.authUrl) {
        setFeedback({
          tone: 'error',
          message:
            json?.error?.message ||
            'YouTube connection is not ready yet. Open the setup guide to finish configuration.',
        });
        setConnecting(false);
        return;
      }
      window.location.assign(json.data.authUrl);
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Could not reach Creator Studio to start your YouTube sign-in.',
      });
      setConnecting(false);
    }
  }

  async function handleRefresh() {
    setRefreshing(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/youtube/status?verify=1', {
        method: 'GET',
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: 'error',
          message:
            json?.error?.message ||
            'Could not refresh your channel details right now.',
        });
        return;
      }
      setStatusData(json.data);
      if (json.data.connected) {
        setFeedback({
          tone: 'success',
          message: 'Channel details verified and refreshed.',
        });
      } else if (json.data.status === 'expired') {
        setFeedback({
          tone: 'error',
          message: 'Your YouTube connection expired. Click Reconnect YouTube to approve access again.',
        });
      }
      router.refresh();
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Could not refresh your channel details right now.',
      });
    } finally {
      setRefreshing(false);
    }
  }

  async function handleConfirmDisconnect() {
    setDisconnecting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/youtube/oauth/disconnect', {
        method: 'POST',
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setFeedback({
          tone: 'error',
          message:
            json?.error?.message ||
            'Could not disconnect your YouTube channel right now.',
        });
        return;
      }
      setConfirmDisconnectOpen(false);
      setStatusData((prev) => ({
        ...prev,
        connected: false,
        status: 'disconnected',
        channel: null,
      }));
      setFeedback({
        tone: 'success',
        message: 'Your YouTube channel has been disconnected from Creator Studio.',
      });
      router.refresh();
    } catch {
      setFeedback({
        tone: 'error',
        message: 'Could not disconnect your YouTube channel right now.',
      });
    } finally {
      setDisconnecting(false);
    }
  }

  const subscriberLabel = channel?.hiddenSubscriberCount
    ? 'Subscribers hidden'
    : formatCompactCount(channel?.subscriberCount) !== null
      ? `${formatCompactCount(channel.subscriberCount)} subscribers`
      : null;

  const videoLabel =
    formatCompactCount(channel?.videoCount) !== null
      ? `${formatCompactCount(channel.videoCount)} videos`
      : null;

  return (
    <>
      <Card className="md:col-span-2">
        <CardHeader className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-zinc-200 bg-zinc-50">
              <YouTubeLogo className="h-5 w-7" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <CardTitle>YouTube Channel Connection</CardTitle>
                <Badge tone={badgeTone}>{badgeText}</Badge>
              </div>
              <CardDescription className="mt-1">
                {isConnected
                  ? 'Your YouTube channel is linked for channel profile and playlist lookup.'
                  : 'Connect your YouTube channel to display your channel profile and load your playlists inside Creator Studio.'}
              </CardDescription>
            </div>
          </div>

          <Link
            href="/integrations/youtube/setup"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50"
          >
            <BookOpen className="h-3.5 w-3.5 text-zinc-500" />
            How to connect YouTube
          </Link>
        </CardHeader>

        <CardContent className="space-y-4">
          {feedback ? (
            <div
              role="status"
              className={`flex items-start gap-2.5 rounded-lg border px-3.5 py-3 text-sm ${
                feedback.tone === 'success'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-rose-200 bg-rose-50 text-rose-900'
              }`}
            >
              {feedback.tone === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              )}
              <span>{feedback.message}</span>
            </div>
          ) : null}

          {isConnected ? (
            <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 sm:p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                <div className="flex items-start gap-4 min-w-0">
                  {channel.channelAvatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={channel.channelAvatarUrl}
                      alt={`${channel.channelTitle} channel avatar`}
                      referrerPolicy="no-referrer"
                      className="h-14 w-14 shrink-0 rounded-full border border-zinc-200 object-cover bg-white"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border border-zinc-200 bg-zinc-900 text-base font-semibold text-white">
                      {(channel.channelTitle || 'Y').slice(0, 1).toUpperCase()}
                    </div>
                  )}

                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-base font-semibold text-zinc-900">
                        {channel.channelTitle}
                      </h3>
                      {channel.channelHandle ? (
                        <span className="text-xs font-medium text-zinc-500">
                          {channel.channelHandle}
                        </span>
                      ) : null}
                    </div>

                    <p className="text-xs text-zinc-500">
                      Channel ID: <span className="font-mono text-zinc-700">{channel.channelId}</span>
                    </p>

                    {channel.channelDescription ? (
                      <p className="line-clamp-2 pt-1 text-sm text-zinc-600">
                        {channel.channelDescription}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-4 pt-2 text-xs text-zinc-600">
                      {subscriberLabel ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Users className="h-3.5 w-3.5 text-zinc-400" />
                          {subscriberLabel}
                        </span>
                      ) : null}
                      {videoLabel ? (
                        <span className="inline-flex items-center gap-1.5">
                          <Video className="h-3.5 w-3.5 text-zinc-400" />
                          {videoLabel}
                        </span>
                      ) : null}
                      <span className={`inline-flex items-center gap-1.5 ${canPublish ? 'text-emerald-700' : 'text-amber-700'}`}>
                        <ShieldCheck className="h-3.5 w-3.5" />
                        {canPublish
                          ? 'Channel & video publishing access active'
                          : 'Read-only access active — approve publishing to upload videos'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {needsUpgrade ? (
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleConnect}
                      loading={connecting}
                      disabled={refreshing || disconnecting}
                    >
                      Approve Publishing
                    </Button>
                  ) : null}
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={handleRefresh}
                    loading={refreshing}
                    disabled={disconnecting}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Refresh info
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setConfirmDisconnectOpen(true)}
                    disabled={refreshing || disconnecting}
                  >
                    <Link2Off className="h-3.5 w-3.5" />
                    Disconnect
                  </Button>
                </div>
              </div>
            </div>
          ) : needsReconnect ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-4 sm:p-5">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <p className="text-sm font-medium text-amber-950">
                    Your YouTube connection needs attention
                  </p>
                  <p className="text-xs text-amber-800">
                    {channel?.channelTitle
                      ? `Access for ${channel.channelTitle} expired or was revoked. Reconnect to restore your channel details.`
                      : 'Your saved YouTube authorization expired or was revoked. Reconnect your account to continue.'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <Button
                    variant="primary"
                    size="md"
                    onClick={handleConnect}
                    loading={connecting}
                    disabled={!setupReady}
                  >
                    Reconnect YouTube
                  </Button>
                  <Button
                    variant="secondary"
                    size="md"
                    onClick={() => setConfirmDisconnectOpen(true)}
                    disabled={connecting}
                  >
                    Disconnect
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
              <div className="space-y-1">
                <p className="text-sm font-medium text-zinc-900">
                  {setupReady
                    ? 'Ready to connect your YouTube account'
                    : 'Finish YouTube setup before connecting'}
                </p>
                <p className="text-xs text-zinc-600">
                  {setupReady
                    ? 'Creator Studio will ask only for read-only access to view your channel details and playlists. Nothing is uploaded or modified.'
                    : 'Follow the step-by-step setup guide to connect your own Google account credentials, then return here to connect.'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {!setupReady ? (
                  <Link
                    href="/integrations/youtube/setup"
                    className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-4 text-sm font-medium text-zinc-900 hover:bg-zinc-50"
                  >
                    Open Setup Guide
                    <ExternalLink className="h-3.5 w-3.5 text-zinc-500" />
                  </Link>
                ) : null}
                <Button
                  variant="primary"
                  size="md"
                  onClick={handleConnect}
                  loading={connecting}
                  disabled={!setupReady}
                >
                  Connect YouTube
                </Button>
              </div>
            </div>
          )}

          <p className="text-xs text-zinc-500">
            {canPublish
              ? 'Channel profile read access and video upload permission are active. Nothing is ever published without your confirmation.'
              : 'Read-only channel access and video upload permission are requested only when you connect or upgrade your YouTube connection.'}
          </p>
        </CardContent>
      </Card>

      <Modal
        open={confirmDisconnectOpen}
        onClose={() => !disconnecting && setConfirmDisconnectOpen(false)}
        title="Disconnect YouTube channel?"
        description="Creator Studio will remove its saved access to your YouTube channel until you connect it again. Your saved video projects, scripts, and thumbnails stay safely on your computer."
        footer={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setConfirmDisconnectOpen(false)}
              disabled={disconnecting}
            >
              Keep connected
            </Button>
            <Button
              variant="danger"
              size="sm"
              onClick={handleConfirmDisconnect}
              loading={disconnecting}
            >
              Disconnect channel
            </Button>
          </>
        }
      >
        <p className="text-sm text-zinc-600">
          You can reconnect the same channel or switch to a different YouTube channel anytime from Integrations.
        </p>
      </Modal>
    </>
  );
}
