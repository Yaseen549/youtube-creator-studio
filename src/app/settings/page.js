'use client';

import { useState } from 'react';
import { DEFAULT_APP_SETTINGS, PRIVACY_OPTIONS } from '@/lib/constants';
import { Button } from '@/components/ui/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card';
import { Input, Select } from '@/components/ui/Input';
import { useToast } from '@/components/ui/Toast';

export default function SettingsPage() {
  const { notify } = useToast();
  const [defaultPrivacy, setDefaultPrivacy] = useState(
    DEFAULT_APP_SETTINGS.defaultPrivacy
  );
  const [defaultTimezone, setDefaultTimezone] = useState(
    DEFAULT_APP_SETTINGS.defaultTimezone
  );
  const [defaultAudience, setDefaultAudience] = useState(
    String(DEFAULT_APP_SETTINGS.defaultMadeForKids)
  );

  function handleSave(event) {
    event.preventDefault();
    notify({
      title: 'Preference saving activates in Phase 2',
      message:
        'Default privacy remains Private and timezone defaults to your studio settings once project storage is connected.',
      tone: 'info',
    });
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900">
          Settings
        </h1>
        <p className="mt-1 text-sm text-zinc-600">
          Configure your default publishing preferences, timezone, and thumbnail guidelines.
        </p>
      </div>

      <form onSubmit={handleSave} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>Default Publishing Preferences</CardTitle>
            <CardDescription>
              Applied automatically whenever you start a new video project
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <Select
              id="default-privacy"
              label="Default Privacy"
              value={defaultPrivacy}
              onChange={(e) => setDefaultPrivacy(e.target.value)}
              options={PRIVACY_OPTIONS.map((p) => ({
                value: p.value,
                label: `${p.label} — ${p.description}`,
              }))}
            />
            <Select
              id="default-audience"
              label="Default Audience Setting"
              value={defaultAudience}
              onChange={(e) => setDefaultAudience(e.target.value)}
              options={[
                { value: 'false', label: 'Not made for kids' },
                { value: 'true', label: 'Made for kids' },
              ]}
            />
            <Input
              id="default-timezone"
              label="Default Scheduling Timezone"
              value={defaultTimezone}
              onChange={(e) => setDefaultTimezone(e.target.value)}
              helperText="Used when choosing a scheduled publish date and time."
            />
            <Input
              id="default-category"
              label="Default Category"
              defaultValue="Education"
              disabled
              helperText="AI can suggest a different category per video."
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Thumbnail &amp; Video Preferences</CardTitle>
            <CardDescription>
              Tailored for YouTube Shorts (1080 × 1920, 30 FPS)
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-zinc-600">
            <p>• Accepted thumbnail formats: JPG or PNG (up to 50 MB).</p>
            <p>• Shorts custom thumbnails attach automatically once YouTube finishes processing the uploaded video.</p>
            <p>• AI thumbnail image generation is currently disabled; manual upload and preview are active.</p>
          </CardContent>
        </Card>

        <div className="flex justify-end">
          <Button type="submit">Save Preferences</Button>
        </div>
      </form>
    </div>
  );
}
