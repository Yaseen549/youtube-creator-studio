'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Lock, ShieldAlert, Video } from 'lucide-react';
import { STUDIO_DEFAULTS } from '@/lib/constants';
import { Button } from '@/components/ui/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';

export function LoginForm({ authMode = 'enforced', studioName = STUDIO_DEFAULTS.name }) {
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const isMisconfigured = authMode === 'misconfigured_prod';

  async function handleSubmit(event) {
    event.preventDefault();
    if (isMisconfigured) return;

    setError('');
    setLoading(true);

    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });

      const payload = await response.json();
      if (!response.ok || !payload.ok) {
        setError(payload?.error?.message || 'Unable to unlock workspace.');
        return;
      }

      router.push('/');
      router.refresh();
    } catch {
      setError('Something went wrong — please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-4 py-12">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-3 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-red-600 text-white">
            <Video className="h-5 w-5" />
          </div>
          <div>
            <CardTitle className="text-xl">{studioName}</CardTitle>
            <CardDescription>
              Enter your workspace passcode to unlock your publishing studio
            </CardDescription>
          </div>
        </CardHeader>
        <CardContent>
          {isMisconfigured ? (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
              <div className="flex items-start gap-2.5">
                <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                <div>
                  <p className="font-medium">Workspace access protection is required</p>
                  <p className="mt-1 text-xs text-rose-800">
                    Access is locked because a workspace passcode and session signing key have not been configured on the server.
                  </p>
                </div>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <Input
                id="owner-passcode"
                type="password"
                label="Workspace Passcode"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter passcode"
                autoComplete="current-password"
                error={error}
                required
              />
              <Button type="submit" className="w-full" loading={loading}>
                <Lock className="h-4 w-4" />
                <span>Unlock Studio</span>
              </Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
