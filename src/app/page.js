import Link from 'next/link';
import {
  ArrowRight,
  CalendarClock,
  CheckCircle2,
  Clapperboard,
  FileEdit,
  Plus,
  Sparkles,
  UploadCloud,
} from 'lucide-react';
import { STUDIO_DEFAULTS } from '@/lib/constants';
import { getDashboardOverview } from '@/services/projects/projectService';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/States';

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  let overview = {
    storageConfigured: false,
    stats: { drafts: 0, scheduled: 0, published: 0, failed: 0 },
    recentDrafts: [],
    upcomingScheduled: [],
    recentPublished: [],
    channel: { connected: false },
  };

  try {
    overview = await getDashboardOverview();
  } catch {
    // Graceful empty fallback if storage is not initialized yet
  }

  return (
    <div className="space-y-8">
      {/* Primary Hero Action */}
      <section className="flex flex-col justify-between gap-6 rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xs sm:flex-row sm:items-center sm:p-8">
        <div className="space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              {overview.channel.connected
                ? `${overview.channel.channelTitle}${overview.channel.channelHandle ? ` (${overview.channel.channelHandle})` : ''}`
                : STUDIO_DEFAULTS.name}
            </span>
            <Badge tone={overview.channel.connected ? 'Connected' : 'Neutral'}>
              {overview.channel.connected ? 'Channel Connected' : 'Channel Not Connected'}
            </Badge>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 sm:text-3xl">
            Prepare and publish your next Short
          </h1>
          <p className="max-w-2xl text-sm text-zinc-600">
            Select a completed video, generate titles, descriptions, tags, and thumbnail ideas with your AI assistant, review every detail, and publish or schedule safely.
          </p>
        </div>

        <div className="flex shrink-0 flex-col gap-2 sm:items-end">
          <Link href="/create">
            <Button size="lg" className="w-full sm:w-auto">
              <Plus className="h-4 w-4" />
              <span>Create a New Video</span>
            </Button>
          </Link>
          <span className="text-xs text-zinc-500">
            Default format: {STUDIO_DEFAULTS.primaryFormat}
          </span>
        </div>
      </section>

      {/* Compact Publishing Overview */}
      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        {[
          { label: 'Drafts', value: overview.stats.drafts, icon: FileEdit },
          { label: 'Scheduled', value: overview.stats.scheduled, icon: CalendarClock },
          { label: 'Published', value: overview.stats.published, icon: CheckCircle2 },
          { label: 'Needs Attention', value: overview.stats.failed, icon: UploadCloud },
        ].map((stat) => {
          const Icon = stat.icon;
          return (
            <Card key={stat.label}>
              <CardContent className="flex items-center justify-between p-4 sm:p-5">
                <div>
                  <p className="text-xs font-medium text-zinc-500">{stat.label}</p>
                  <p className="mt-1 tabular-nums text-2xl font-semibold text-zinc-900">
                    {stat.value}
                  </p>
                </div>
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-zinc-100 text-zinc-600">
                  <Icon className="h-4 w-4" aria-hidden="true" />
                </div>
              </CardContent>
            </Card>
          );
        })}
      </section>

      {/* Recent Drafts, Scheduled Queue & Recent Published */}
      <div className="grid gap-6 lg:grid-cols-3">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Drafts</CardTitle>
              <CardDescription>Projects you can resume editing</CardDescription>
            </div>
            <Link
              href="/drafts"
              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-900"
            >
              <span>View all</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent>
            {overview.recentDrafts.length === 0 ? (
              <EmptyState
                icon={FileEdit}
                title="No saved drafts yet"
                description="Start a new video project to import a Short and save your first draft."
                action={
                  <Link href="/create">
                    <Button variant="secondary" size="sm">
                      <Clapperboard className="h-3.5 w-3.5" />
                      <span>Open Studio</span>
                    </Button>
                  </Link>
                }
              />
            ) : (
              <ul className="divide-y divide-zinc-100">
                {overview.recentDrafts.map((draft) => (
                  <li key={draft.id} className="flex items-center justify-between py-2.5">
                    <Link
                      href={`/library/${draft.id}`}
                      className="truncate text-sm font-medium text-zinc-800 hover:underline"
                    >
                      {draft.title}
                    </Link>
                    <Badge tone={draft.status}>{draft.status}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Upcoming Scheduled</CardTitle>
              <CardDescription>Queued releases with confirmed dates</CardDescription>
            </div>
            <Link
              href="/history"
              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-900"
            >
              <span>History</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent>
            {overview.upcomingScheduled.length === 0 ? (
              <EmptyState
                icon={CalendarClock}
                title="No scheduled videos"
                description="Videos scheduled for future release will appear here with their local publish time."
              />
            ) : (
              <ul className="divide-y divide-zinc-100">
                {overview.upcomingScheduled.map((item) => (
                  <li key={item.id} className="flex items-center justify-between py-2.5">
                    <span className="truncate text-sm font-medium text-zinc-800">
                      {item.video_title}
                    </span>
                    <Badge tone="Scheduled">Scheduled</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recently Published</CardTitle>
              <CardDescription>Verified YouTube releases</CardDescription>
            </div>
            <Link
              href="/history"
              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-600 hover:text-zinc-900"
            >
              <span>View all</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </CardHeader>
          <CardContent>
            {overview.recentPublished.length === 0 ? (
              <EmptyState
                icon={Sparkles}
                title="No published videos yet"
                description="Once a video is confirmed on YouTube, its title and direct link will appear here."
              />
            ) : (
              <ul className="divide-y divide-zinc-100">
                {overview.recentPublished.map((item) => (
                  <li key={item.id} className="flex items-center justify-between py-2.5">
                    <span className="truncate text-sm font-medium text-zinc-800">
                      {item.video_title}
                    </span>
                    <Badge tone="Published">Published</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
