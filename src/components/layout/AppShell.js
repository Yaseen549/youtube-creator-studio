'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  Clapperboard,
  FileEdit,
  Film,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Plug,
  Settings,
  ShieldAlert,
  UploadCloud,
  Video,
  X,
} from 'lucide-react';
import { NAV_ITEMS, STUDIO_DEFAULTS } from '@/lib/constants';
import { Badge, StatusIndicator } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';

const ICON_MAP = {
  LayoutDashboard,
  Clapperboard,
  Film,
  UploadCloud,
  FileEdit,
  History,
  Plug,
  Settings,
};

export function AppShell({
  children,
  authMode = 'dev_open',
  studioName = STUDIO_DEFAULTS.name,
  channelConnected = false,
  channelLabel = STUDIO_DEFAULTS.defaultChannelLabel,
  channelHandle = '',
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  if (pathname === '/login') {
    return <div className="min-h-screen bg-zinc-50">{children}</div>;
  }

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch('/api/auth/logout', { method: 'POST' });
      router.push('/login');
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

  const navContent = (
    <nav className="flex flex-1 flex-col justify-between p-4" aria-label="Main navigation">
      <div className="space-y-6">
        <Link
          href="/"
          className="flex items-center gap-2.5 px-2 py-1"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-red-600 text-white">
            <Video className="h-4 w-4" aria-hidden="true" />
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight text-zinc-900">
              {studioName}
            </p>
            <p className="text-xs text-zinc-500">
              {channelConnected && channelHandle ? channelHandle : 'Self-Hosted Studio'}
            </p>
          </div>
        </Link>

        <div className="space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = ICON_MAP[item.icon] || LayoutDashboard;
            const active =
              item.href === '/'
                ? pathname === '/'
                : pathname === item.href || pathname.startsWith(`${item.href}/`);

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileMenuOpen(false)}
                className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-zinc-900 text-white'
                    : 'text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </div>

      <div className="space-y-3 border-t border-zinc-200 pt-4">
        <Link
          href="/integrations"
          onClick={() => setMobileMenuOpen(false)}
          className="block rounded-lg border border-zinc-200 bg-zinc-50 p-3 transition-colors hover:bg-zinc-100"
        >
          <StatusIndicator
            label={channelConnected ? channelLabel : 'YouTube not connected'}
            active={channelConnected}
            detail={
              channelConnected && channelHandle
                ? channelHandle
                : 'Connect when ready'
            }
          />
        </Link>

        {authMode === 'enforced' ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={handleSignOut}
            loading={signingOut}
            className="w-full justify-start text-zinc-600"
          >
            <LogOut className="h-4 w-4" />
            <span>Lock Workspace</span>
          </Button>
        ) : null}
      </div>
    </nav>
  );

  return (
    <div className="min-h-screen bg-zinc-50 text-zinc-900 lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-zinc-200 bg-white lg:flex lg:flex-col">
        {navContent}
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            className="fixed inset-0 bg-zinc-950/40"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex w-72 max-w-[85vw] flex-col bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-zinc-100 px-4 py-3">
              <span className="text-sm font-semibold text-zinc-900">Menu</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 cursor-pointer"
                aria-label="Close navigation menu"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {navContent}
          </aside>
        </div>
      ) : null}

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-zinc-200 bg-white/95 px-4 backdrop-blur-xs sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-100 lg:hidden cursor-pointer"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2">
              <span className="text-sm font-medium text-zinc-800">
                {channelConnected ? channelLabel : studioName}
              </span>
              <span className="hidden text-xs text-zinc-400 sm:inline">•</span>
              <span className="hidden text-xs text-zinc-500 sm:inline">
                {STUDIO_DEFAULTS.primaryFormat}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Link href="/integrations">
              <Badge tone={channelConnected ? 'Connected' : 'Neutral'}>
                {channelConnected ? 'Channel Connected' : 'Channel Not Connected'}
              </Badge>
            </Link>
            <Link href="/create" className="hidden sm:inline-flex">
              <Button size="sm">Create a New Video</Button>
            </Link>
          </div>
        </header>

        {authMode === 'dev_open' ? (
          <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-900 sm:px-6">
            <div className="mx-auto flex max-w-6xl items-center gap-2">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-700" />
              <span>
                Local workspace mode: add a workspace passcode before sharing or publishing this app online.
              </span>
            </div>
          </div>
        ) : null}

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
          {children}
        </main>
      </div>
    </div>
  );
}
