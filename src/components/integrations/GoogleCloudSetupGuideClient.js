'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Circle,
  Copy,
  ExternalLink,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Wrench,
} from 'lucide-react';
import {
  ENV_VARIABLE_CLASSIFICATIONS,
  GOOGLE_CLOUD_SETUP_STEPS,
  OAUTH_SCOPES_BY_PHASE,
  OFFICIAL_REFERENCE_LINKS,
} from '@/lib/docs/googleCloudGuide';
import { Badge } from '@/components/ui/Badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/Card';

const PROGRESS_STORAGE_KEY = 'creator-studio-gc-guide-completed-v1';

function CopyButton({ value, label = 'Copy' }) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  }

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-1.5 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-700 hover:bg-zinc-50 cursor-pointer shrink-0"
    >
      {copied ? (
        <>
          <Check className="h-3.5 w-3.5 text-emerald-600" />
          Copied
        </>
      ) : (
        <>
          <Copy className="h-3.5 w-3.5 text-zinc-500" />
          {label}
        </>
      )}
    </button>
  );
}

function StepIllustration({ diagramType }) {
  const wrapperClass =
    'rounded-xl border border-zinc-200 bg-zinc-50 p-3.5 space-y-2.5 text-xs text-zinc-700';

  return (
    <div className={wrapperClass}>
      <div className="flex items-center justify-between border-b border-zinc-200/80 pb-2">
        <span className="font-medium text-zinc-500 uppercase tracking-wider text-[10px]">
          Simplified Console Illustration
        </span>
        <span className="text-[10px] text-zinc-400">Reference UI guide</span>
      </div>

      {diagramType === 'project-selector' && (
        <div className="space-y-2">
          <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-3 py-2">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-zinc-800">Google Cloud</span>
              <span className="rounded border border-sky-300 bg-sky-50 px-2 py-0.5 font-medium text-sky-800">
                Select a project v
              </span>
            </div>
            <span className="text-zinc-400">Console Top Bar</span>
          </div>
          <div className="rounded-lg border border-dashed border-sky-300 bg-white p-2.5 flex items-center justify-between">
            <span>Modal: Select a project</span>
            <span className="rounded bg-sky-600 px-2.5 py-1 font-medium text-white">
              New Project
            </span>
          </div>
        </div>
      )}

      {diagramType === 'enable-api' && (
        <div className="rounded-lg border border-zinc-200 bg-white p-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-semibold text-zinc-900">YouTube Data API v3</p>
            <p className="text-zinc-500">Google Enterprise API — APIs &amp; Services</p>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded bg-sky-600 px-3 py-1 font-medium text-white">
              Enable
            </span>
            <span className="text-zinc-400">-&gt; API enabled</span>
          </div>
        </div>
      )}

      {diagramType === 'auth-platform' && (
        <div className="grid gap-2 sm:grid-cols-3">
          <div className="rounded-lg border border-zinc-200 bg-white p-2.5">
            <p className="font-semibold text-zinc-900">1. Branding</p>
            <p className="text-zinc-500 mt-1">App name: Creator Studio</p>
            <p className="text-zinc-500">Support email: you@gmail.com</p>
          </div>
          <div className="rounded-lg border border-zinc-200 bg-white p-2.5">
            <p className="font-semibold text-zinc-900">2. Audience</p>
            <p className="text-zinc-500 mt-1">User type: External</p>
            <p className="text-zinc-500">Status: Testing</p>
          </div>
          <div className="rounded-lg border border-sky-200 bg-sky-50/70 p-2.5">
            <p className="font-semibold text-sky-900">3. Test users</p>
            <p className="text-sky-800 mt-1">+ Add users</p>
            <p className="text-sky-700">Your channel Gmail address</p>
          </div>
        </div>
      )}

      {diagramType === 'oauth-scopes' && (
        <div className="space-y-2 rounded-lg border border-zinc-200 bg-white p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono text-[11px] text-emerald-800">
              [x] .../auth/youtube.readonly
            </span>
            <Badge tone="Connected">Phase 5 Active</Badge>
          </div>
          <div className="flex items-center justify-between gap-2 opacity-60">
            <span className="font-mono text-[11px] text-zinc-600">
              [ ] .../auth/youtube.upload
            </span>
            <Badge tone="Neutral">Phase 6 Later</Badge>
          </div>
        </div>
      )}

      {diagramType === 'oauth-client' && (
        <div className="rounded-lg border border-zinc-200 bg-white p-3 space-y-2">
          <div className="flex justify-between">
            <span className="text-zinc-500">Application type:</span>
            <span className="font-medium text-zinc-900">Web application</span>
          </div>
          <div className="flex flex-wrap justify-between gap-1">
            <span className="text-zinc-500">Authorized JavaScript origins:</span>
            <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-[11px]">
              http://localhost:3000
            </code>
          </div>
          <div className="flex flex-wrap justify-between gap-1">
            <span className="text-zinc-500">Authorized redirect URIs:</span>
            <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-[11px]">
              http://localhost:3000/api/youtube/oauth/callback
            </code>
          </div>
        </div>
      )}

      {diagramType === 'api-key' && (
        <div className="rounded-lg border border-zinc-200 bg-white p-3 space-y-1.5">
          <p className="font-semibold text-zinc-900">Credentials -&gt; + Create credentials -&gt; API key</p>
          <p className="text-zinc-600">
            API restrictions: <strong>Restrict key -&gt; YouTube Data API v3</strong>
          </p>
          <p className="text-amber-700">
            Note: API key only handles public read-only lookups; OAuth is required for channels &amp; uploads.
          </p>
        </div>
      )}

      {diagramType === 'terminal-keys' && (
        <div className="rounded-lg border border-zinc-800 bg-zinc-900 p-3 font-mono text-[11px] text-zinc-100 space-y-1">
          <div className="flex items-center gap-1.5 text-zinc-400">
            <Terminal className="h-3.5 w-3.5" />
            <span>Run twice cleanly:</span>
          </div>
          <p className="text-emerald-300">1st output -&gt; TOKEN_ENCRYPTION_KEY (64 hex chars)</p>
          <p className="text-sky-300">2nd output -&gt; OWNER_SESSION_SECRET (64 hex chars)</p>
        </div>
      )}

      {diagramType === 'env-file' && (
        <div className="rounded-lg border border-zinc-200 bg-white p-3 space-y-1.5">
          <div className="flex items-center gap-1.5 font-medium text-zinc-900">
            <KeyRound className="h-3.5 w-3.5 text-zinc-500" />
            <span>.env.local (Server-only &amp; gitignored)</span>
          </div>
          <p className="text-zinc-600">
            Credentials live only in <code className="bg-zinc-100 px-1 rounded">.env.local</code> on your machine — never entered in browser forms or committed to Git.
          </p>
        </div>
      )}

      {diagramType === 'connect-flow' && (
        <div className="rounded-lg border border-zinc-200 bg-white p-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="rounded bg-zinc-100 px-2 py-1 font-medium">Integrations</span>
          <span className="text-zinc-400">-&gt;</span>
          <span className="rounded bg-red-600 px-2 py-1 font-medium text-white">Connect YouTube</span>
          <span className="text-zinc-400">-&gt;</span>
          <span className="rounded bg-sky-50 border border-sky-200 px-2 py-1 text-sky-900">Google Consent</span>
          <span className="text-zinc-400">-&gt;</span>
          <span className="rounded bg-emerald-50 border border-emerald-200 px-2 py-1 font-medium text-emerald-800">Channel Connected</span>
        </div>
      )}

      {diagramType === 'troubleshooting' && (
        <div className="rounded-lg border border-zinc-200 bg-white p-3 flex items-center gap-2 text-zinc-600">
          <Wrench className="h-4 w-4 text-zinc-500 shrink-0" />
          <span>Expand or scan the checklist items below if Google shows a sign-in warning or mismatch error.</span>
        </div>
      )}
    </div>
  );
}

export function GoogleCloudSetupGuideClient({ serverReadiness }) {
  const [completedSteps, setCompletedSteps] = useState([]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(PROGRESS_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          setCompletedSteps(parsed);
        }
      }
    } catch {
      // Ignore storage errors cleanly
    }
  }, []);

  function toggleStep(stepNumber) {
    setCompletedSteps((prev) => {
      const next = prev.includes(stepNumber)
        ? prev.filter((n) => n !== stepNumber)
        : [...prev, stepNumber].sort((a, b) => a - b);
      try {
        window.localStorage.setItem(PROGRESS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/integrations"
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Integrations
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={serverReadiness?.oauthConfigured ? 'Connected' : 'Neutral'}>
            {serverReadiness?.oauthConfigured
              ? 'OAuth env ready on server'
              : 'OAuth env pending in .env.local'}
          </Badge>
          {serverReadiness?.channelConnected ? (
            <Badge tone="Connected">Channel connected</Badge>
          ) : null}
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-2xl">Google Cloud &amp; YouTube Setup Guide</CardTitle>
          <CardDescription>
            Step-by-step instructions to create your own Google Cloud OAuth credentials for Creator Studio. Check off steps as you complete them.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between text-xs text-zinc-600">
            <span>
              Guide checklist progress: <strong>{completedSteps.length}</strong> of{' '}
              <strong>{GOOGLE_CLOUD_SETUP_STEPS.length}</strong> steps checked
            </span>
            <span>All secrets stay inside local `.env.local`</span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-100">
            <div
              className="h-full rounded-full bg-emerald-600 transition-all duration-300"
              style={{
                width: `${Math.round(
                  (completedSteps.length / GOOGLE_CLOUD_SETUP_STEPS.length) * 100
                )}%`,
              }}
            />
          </div>

          <div className="grid gap-3 pt-1 sm:grid-cols-2">
            {OAUTH_SCOPES_BY_PHASE.map((item) => (
              <div
                key={item.scope}
                className={`rounded-lg border p-3 text-xs ${
                  item.activeNow
                    ? 'border-emerald-200 bg-emerald-50/70'
                    : 'border-zinc-200 bg-zinc-50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-zinc-900">{item.phase}</span>
                  <Badge tone={item.activeNow ? 'Connected' : 'Neutral'}>
                    {item.activeNow ? 'Active' : 'Future'}
                  </Badge>
                </div>
                <p className="mt-1.5 font-mono text-[11px] break-all text-zinc-800">
                  {item.scope}
                </p>
                <p className="mt-1 text-zinc-600">{item.purpose}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="space-y-5">
        {GOOGLE_CLOUD_SETUP_STEPS.map((step) => {
          const isDone = completedSteps.includes(step.number);
          return (
            <Card key={step.id} id={step.id}>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5">
                    <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-zinc-900 text-xs font-semibold text-white">
                      {step.number}
                    </span>
                    <CardTitle>{step.title}</CardTitle>
                  </div>
                  <CardDescription>{step.summary}</CardDescription>
                </div>

                <button
                  type="button"
                  onClick={() => toggleStep(step.number)}
                  className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium cursor-pointer shrink-0 ${
                    isDone
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  {isDone ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                      Completed
                    </>
                  ) : (
                    <>
                      <Circle className="h-3.5 w-3.5 text-zinc-400" />
                      Mark complete
                    </>
                  )}
                </button>
              </CardHeader>

              <CardContent className="space-y-4">
                {step.url ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3.5 py-2.5">
                    <div className="min-w-0">
                      <p className="text-[11px] font-medium uppercase tracking-wide text-sky-900">
                        {step.urlLabel}
                      </p>
                      <a
                        href={step.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:underline break-all"
                      >
                        {step.url}
                        <ExternalLink className="h-3 w-3 shrink-0" />
                      </a>
                    </div>
                    <CopyButton value={step.url} label="Copy URL" />
                  </div>
                ) : null}

                <ol className="list-decimal space-y-2 pl-5 text-sm text-zinc-700">
                  {step.instructions.map((line, index) => (
                    <li key={index} className="leading-relaxed">
                      {line}
                    </li>
                  ))}
                </ol>

                {step.copyValues?.map((item) => (
                  <div
                    key={item.label}
                    className="rounded-lg border border-zinc-200 bg-zinc-900 p-3 text-zinc-100"
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-zinc-300">
                        {item.label}
                      </span>
                      <CopyButton value={item.value} />
                    </div>
                    <pre className="overflow-x-auto text-xs leading-relaxed text-zinc-100 font-mono">
                      <code>{item.value}</code>
                    </pre>
                  </div>
                ))}

                {step.number === 8 ? (
                  <div className="overflow-x-auto rounded-lg border border-zinc-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-zinc-50 text-zinc-600 border-b border-zinc-200">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Variable</th>
                          <th className="px-3 py-2 font-semibold">Category</th>
                          <th className="px-3 py-2 font-semibold">Visibility</th>
                          <th className="px-3 py-2 font-semibold">Purpose</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 bg-white">
                        {ENV_VARIABLE_CLASSIFICATIONS.map((row) => (
                          <tr key={row.name}>
                            <td className="px-3 py-2 font-mono text-[11px] text-zinc-900">
                              {row.name}
                            </td>
                            <td className="px-3 py-2 text-zinc-700">{row.category}</td>
                            <td className="px-3 py-2 text-zinc-600">{row.visibility}</td>
                            <td className="px-3 py-2 text-zinc-600">{row.description}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : null}

                {step.troubleshootingItems ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {step.troubleshootingItems.map((item) => (
                      <div
                        key={item.problem}
                        className="rounded-lg border border-zinc-200 bg-white p-3.5 space-y-1.5"
                      >
                        <div className="flex items-start gap-2">
                          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                          <p className="text-xs font-semibold text-zinc-900">
                            {item.problem}
                          </p>
                        </div>
                        <p className="text-xs leading-relaxed text-zinc-600 pl-6">
                          {item.fix}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : null}

                <StepIllustration diagramType={step.diagramType} />
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-5 w-5 text-emerald-600" />
            <CardTitle>Official References &amp; Credential Safety</CardTitle>
          </div>
          <CardDescription>
            Creator Studio keeps all client secrets, OAuth tokens, and encryption keys strictly on the server.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-2.5 sm:grid-cols-2">
            {OFFICIAL_REFERENCE_LINKS.map((ref) => (
              <a
                key={ref.url}
                href={ref.url}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center justify-between rounded-lg border border-zinc-200 bg-white px-3.5 py-2.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50"
              >
                <span>{ref.title}</span>
                <ExternalLink className="h-3.5 w-3.5 text-zinc-400 shrink-0" />
              </a>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-zinc-100">
            <span className="text-xs text-zinc-500">
              Also available in Markdown at <code className="bg-zinc-100 px-1.5 py-0.5 rounded">docs/GOOGLE_CLOUD_SETUP.md</code>
            </span>
            <Link
              href="/integrations"
              className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
            >
              Return to Integrations
            </Link>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
