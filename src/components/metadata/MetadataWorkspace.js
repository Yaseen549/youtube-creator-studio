'use client';

import { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  RefreshCw,
  Save,
  Sparkles,
} from 'lucide-react';
import { YOUTUBE_CATEGORIES } from '@/services/ai/schemas';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/Card';
import { Input, Select, Textarea } from '@/components/ui/Input';
import { ConfirmDialog } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';

function FieldLabelRow({ label, isEdited, onRegenerate, regenerating }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium text-zinc-800">{label}</span>
        {isEdited ? (
          <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[11px] font-medium text-zinc-600">
            Edited
          </span>
        ) : null}
      </div>
      {onRegenerate ? (
        <button
          type="button"
          onClick={onRegenerate}
          disabled={regenerating}
          className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-zinc-600 hover:bg-zinc-100 hover:text-zinc-900 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`h-3 w-3 ${regenerating ? 'animate-spin' : ''}`} />
          <span>{regenerating ? 'Refreshing...' : 'Regenerate'}</span>
        </button>
      ) : null}
    </div>
  );
}

function hydrateFormFromProject(project) {
  const m = project?.metadata || {};
  return {
    selectedTitle: m.selected_title || project?.title || '',
    titleOptions: Array.isArray(m.title_options) ? m.title_options : [],
    shortDescription: m.short_description || '',
    longDescription: m.long_description || '',
    hashtagsText: Array.isArray(m.hashtags) ? m.hashtags.join(' ') : '',
    searchTagsText: Array.isArray(m.search_tags) ? m.search_tags.join(', ') : '',
    categoryId: m.category_id || '27',
    categoryName: m.category_name || 'Education',
    suggestedPlaylistName: m.suggested_playlist_name || '',
    thumbnailText: m.thumbnail_text || '',
    thumbnailConcept: m.thumbnail_concept || '',
    suggestedPinnedComment: m.pinned_comment || '',
    chaptersText: Array.isArray(m.chapters)
      ? m.chapters.map((c) => `${c.timestamp} ${c.title}`).join('\n')
      : '',
    madeForKids: Boolean(m.made_for_kids),
    editedFields: m.edited_fields || {},
  };
}

function parseHashtags(raw) {
  return raw
    .split(/[\s,]+/)
    .map((item) => item.trim())
    .filter(Boolean)
    .map((item) => (item.startsWith('#') ? item : `#${item}`));
}

function parseSearchTags(raw) {
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function parseChapters(raw) {
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const match = /^(\d{1,2}:\d{2}(?::\d{2})?)\s+(.+)$/.exec(line);
      if (match) {
        return { timestamp: match[1], title: match[2].trim() };
      }
      return { timestamp: '00:00', title: line };
    });
}

export function MetadataWorkspace({
  project,
  aiConfigured = false,
  onProjectUpdated,
  onTitleSelected,
}) {
  const { notify } = useToast();
  const [form, setForm] = useState(() => hydrateFormFromProject(project));
  const [analysis, setAnalysis] = useState(project?.ai_analysis || null);
  const [generatingStage, setGeneratingStage] = useState(''); // '' | 'analyzing' | 'generating'
  const [regeneratingField, setRegeneratingField] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorBanner, setErrorBanner] = useState('');
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [overwriteDialogOpen, setOverwriteDialogOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState('');

  useEffect(() => {
    setForm(hydrateFormFromProject(project));
    setAnalysis(project?.ai_analysis || null);
  }, [project]);

  const hasEditedFields = Object.values(form.editedFields || {}).some(Boolean);
  const searchTagChars = parseSearchTags(form.searchTagsText).join(',').length;

  function markFieldEdited(fieldKey, patch) {
    setForm((prev) => ({
      ...prev,
      ...patch,
      editedFields: { ...prev.editedFields, [fieldKey]: true },
    }));
  }

  async function copyText(key, value) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(''), 1800);
    } catch {
      notify({
        title: 'Copy unavailable',
        message: 'Please copy the text manually.',
        tone: 'info',
      });
    }
  }

  async function runGeneration(overwriteEditedFields = false) {
    if (!project?.id) {
      setErrorBanner('Save your video and script to your library first before generating details.');
      return;
    }

    setErrorBanner('');
    setGeneratingStage('analyzing');

    try {
      const analyzeRes = await fetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: project.id }),
      });
      const analyzePayload = await analyzeRes.json();

      if (!analyzeRes.ok || !analyzePayload.ok) {
        setErrorBanner(
          analyzePayload?.error?.message || 'Could not understand your video context.'
        );
        return;
      }

      setAnalysis(analyzePayload.data.analysis);
      setGeneratingStage('generating');

      const genRes = await fetch('/api/ai/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId: project.id,
          overwriteEditedFields,
        }),
      });
      const genPayload = await genRes.json();

      if (!genRes.ok || !genPayload.ok) {
        setErrorBanner(
          genPayload?.error?.message || 'Could not generate video details.'
        );
        return;
      }

      const updatedProject = genPayload.data.project;
      setAnalysis(genPayload.data.analysis);
      setForm(hydrateFormFromProject(updatedProject));
      onProjectUpdated?.(updatedProject);
      if (updatedProject.metadata?.selected_title) {
        onTitleSelected?.(updatedProject.metadata.selected_title);
      }

      const preservedCount = genPayload.data.preservedEditedFields?.length || 0;
      notify({
        title: 'Your video is ready to review',
        message:
          preservedCount > 0
            ? `Generated fresh suggestions while keeping ${preservedCount} manually edited field(s).`
            : 'Generated titles, descriptions, tags, and thumbnail ideas.',
        tone: 'success',
      });
    } catch {
      setErrorBanner('Something went wrong while generating details — your edits were kept.');
    } finally {
      setGeneratingStage('');
    }
  }

  function handleGenerateClick() {
    if (hasEditedFields) {
      setOverwriteDialogOpen(true);
      return;
    }
    runGeneration(false);
  }

  async function handleRegenerateField(fieldName) {
    if (!project?.id) {
      setErrorBanner('Save your video to the library before regenerating individual suggestions.');
      return;
    }
    setErrorBanner('');
    setRegeneratingField(fieldName);

    try {
      const response = await fetch('/api/ai/regenerate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectId: project.id, fieldName }),
      });
      const payload = await response.json();

      if (!response.ok || !payload.ok) {
        setErrorBanner(
          payload?.error?.message || 'Could not refresh that suggestion — please try again.'
        );
        return;
      }

      const updatedProject = payload.data.project;
      setForm(hydrateFormFromProject(updatedProject));
      onProjectUpdated?.(updatedProject);
      notify({
        title: 'Suggestion refreshed',
        message: 'Updated that field without changing your other edits.',
        tone: 'success',
      });
    } catch {
      setErrorBanner('Could not refresh that suggestion — your existing text was kept.');
    } finally {
      setRegeneratingField('');
    }
  }

  async function handleSaveMetadata() {
    if (!project?.id) {
      setErrorBanner('Save your video to the library before saving metadata edits.');
      return;
    }

    setSaving(true);
    setErrorBanner('');

    try {
      const response = await fetch(`/api/projects/${project.id}/metadata`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          selectedTitle: form.selectedTitle.trim(),
          titleOptions:
            form.titleOptions.length > 0
              ? form.titleOptions
              : form.selectedTitle.trim()
                ? [form.selectedTitle.trim()]
                : [],
          shortDescription: form.shortDescription,
          longDescription: form.longDescription,
          hashtags: parseHashtags(form.hashtagsText),
          searchTags: parseSearchTags(form.searchTagsText),
          suggestedCategory: {
            id: form.categoryId,
            name: form.categoryName,
          },
          suggestedPlaylistName: form.suggestedPlaylistName,
          thumbnailText: form.thumbnailText,
          thumbnailConcept: form.thumbnailConcept,
          suggestedPinnedComment: form.suggestedPinnedComment,
          chapters: parseChapters(form.chaptersText),
          madeForKids: form.madeForKids,
        }),
      });
      const payload = await response.json();

      if (!response.ok || !payload.ok) {
        setErrorBanner(payload?.error?.message || 'Could not save metadata changes.');
        return;
      }

      const updated = payload.data.project;
      setForm(hydrateFormFromProject(updated));
      onProjectUpdated?.(updated);
      onTitleSelected?.(form.selectedTitle.trim());
      notify({
        title: 'Draft saved',
        message: 'Your video details and edits are safely saved.',
        tone: 'success',
      });
    } catch {
      setErrorBanner('Something went wrong while saving — please try again.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div>
            <CardTitle>2. Video Details (Review &amp; Edit)</CardTitle>
            <CardDescription>
              Generate titles, descriptions, tags, and thumbnail ideas from your script, then refine any field
            </CardDescription>
          </div>
          <Button
            onClick={handleGenerateClick}
            loading={Boolean(generatingStage)}
            disabled={!project?.id}
          >
            <Sparkles className="h-4 w-4" />
            <span>
              {generatingStage === 'analyzing'
                ? 'Understanding your content...'
                : generatingStage === 'generating'
                  ? 'Generating video details...'
                  : form.titleOptions.length > 0
                    ? 'Regenerate Suggestions'
                    : 'Generate Metadata'}
            </span>
          </Button>
        </CardHeader>

        <CardContent className="space-y-5">
          {!aiConfigured ? (
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-xs text-zinc-600">
              AI setup required for automatic generation. You can still write, edit, and save every field manually.
            </div>
          ) : null}

          {!project?.id ? (
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2.5 text-xs text-zinc-600">
              Save your selected video and script on the left to unlock AI generation and draft saving.
            </div>
          ) : null}

          {errorBanner ? (
            <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <span>{errorBanner}</span>
            </div>
          ) : null}

          {analysis ? (
            <div className="space-y-2.5 rounded-xl border border-zinc-200 bg-zinc-50/80 p-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-zinc-900">AI Content Understanding</span>
                <div className="flex flex-wrap gap-1.5">
                  <Badge tone="Ready">{analysis.contentCategory}</Badge>
                  <Badge tone="Neutral">{analysis.tone}</Badge>
                </div>
              </div>
              <p className="text-zinc-700">
                <span className="font-medium text-zinc-900">Subject:</span> {analysis.mainSubject} — {analysis.mainMessage}
              </p>
              {analysis.canonVsTheoryNotes ? (
                <p className="rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-amber-900">
                  <span className="font-medium">Canon vs. Theory Note:</span> {analysis.canonVsTheoryNotes}
                </p>
              ) : null}
              {analysis.potentiallyMisleadingClaims?.length > 0 ? (
                <p className="text-amber-800">
                  <span className="font-medium">Double-check claims:</span>{' '}
                  {analysis.potentiallyMisleadingClaims.join('; ')}
                </p>
              ) : null}
            </div>
          ) : null}

          {/* Title Suggestions + Final Title */}
          <div className="space-y-2.5">
            <FieldLabelRow
              label="Video Title"
              isEdited={Boolean(form.editedFields.selectedTitle)}
              onRegenerate={() => handleRegenerateField('titleOptions')}
              regenerating={regeneratingField === 'titleOptions'}
            />

            {form.titleOptions.length > 0 ? (
              <div className="space-y-1.5">
                <p className="text-xs text-zinc-500">AI Suggestions — click one to use it:</p>
                <div className="flex flex-col gap-1.5">
                  {form.titleOptions.map((option) => {
                    const active = form.selectedTitle === option;
                    return (
                      <button
                        key={option}
                        type="button"
                        onClick={() => {
                          markFieldEdited('selectedTitle', { selectedTitle: option });
                          onTitleSelected?.(option);
                        }}
                        className={`flex items-center justify-between rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                          active
                            ? 'border-zinc-900 bg-zinc-900 text-white'
                            : 'border-zinc-200 bg-white text-zinc-800 hover:bg-zinc-50'
                        }`}
                      >
                        <span>{option}</span>
                        {active ? <Check className="h-3.5 w-3.5 shrink-0" /> : null}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : null}

            <Input
              id="video-title"
              value={form.selectedTitle}
              maxLength={100}
              onChange={(e) => {
                markFieldEdited('selectedTitle', { selectedTitle: e.target.value });
                onTitleSelected?.(e.target.value);
              }}
              placeholder="Write or pick your final YouTube title (up to 100 characters)"
              helperText={`${form.selectedTitle.length} / 100 characters`}
            />
          </div>

          {/* Short Description */}
          <div className="space-y-1.5">
            <FieldLabelRow
              label="Short Description"
              isEdited={Boolean(form.editedFields.shortDescription)}
              onRegenerate={() => handleRegenerateField('shortDescription')}
              regenerating={regeneratingField === 'shortDescription'}
            />
            <Textarea
              id="short-description"
              rows={2}
              value={form.shortDescription}
              maxLength={500}
              onChange={(e) =>
                markFieldEdited('shortDescription', { shortDescription: e.target.value })
              }
              placeholder="Punchy 1–2 sentence hook for Shorts and top-of-description preview..."
            />
          </div>

          {/* Long Description */}
          <div className="space-y-1.5">
            <FieldLabelRow
              label="Full Description"
              isEdited={Boolean(form.editedFields.longDescription)}
              onRegenerate={() => handleRegenerateField('longDescription')}
              regenerating={regeneratingField === 'longDescription'}
            />
            <Textarea
              id="long-description"
              rows={5}
              value={form.longDescription}
              maxLength={5000}
              onChange={(e) =>
                markFieldEdited('longDescription', { longDescription: e.target.value })
              }
              placeholder="Complete description grounded in your script..."
              helperText={`${form.longDescription.length} / 5000 characters`}
            />
          </div>

          {/* Hashtags & Search Tags */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <FieldLabelRow
                label="Hashtags"
                isEdited={Boolean(form.editedFields.hashtags)}
                onRegenerate={() => handleRegenerateField('hashtags')}
                regenerating={regeneratingField === 'hashtags'}
              />
              <Input
                id="hashtags"
                value={form.hashtagsText}
                onChange={(e) =>
                  markFieldEdited('hashtags', { hashtagsText: e.target.value })
                }
                placeholder="#Shorts #Science #Explainer"
              />
            </div>

            <div className="space-y-1.5">
              <FieldLabelRow
                label="Search Tags"
                isEdited={Boolean(form.editedFields.searchTags)}
                onRegenerate={() => handleRegenerateField('searchTags')}
                regenerating={regeneratingField === 'searchTags'}
              />
              <Input
                id="search-tags"
                value={form.searchTagsText}
                onChange={(e) =>
                  markFieldEdited('searchTags', { searchTagsText: e.target.value })
                }
                placeholder="Comma-separated search keywords"
                helperText={`${searchTagChars} / 500 combined tag characters`}
              />
            </div>
          </div>

          {/* Playlist & Pinned Comment */}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <FieldLabelRow
                label="Suggested Playlist (Manual)"
                isEdited={Boolean(form.editedFields.suggestedPlaylistName)}
                onRegenerate={() => handleRegenerateField('suggestedPlaylistName')}
                regenerating={regeneratingField === 'suggestedPlaylistName'}
              />
              <Input
                id="playlist-suggestion"
                value={form.suggestedPlaylistName}
                onChange={(e) =>
                  markFieldEdited('suggestedPlaylistName', {
                    suggestedPlaylistName: e.target.value,
                  })
                }
                placeholder="Suggested playlist name"
              />
            </div>

            <div className="space-y-1.5">
              <FieldLabelRow
                label="Suggested Pinned Comment"
                isEdited={Boolean(form.editedFields.suggestedPinnedComment)}
                onRegenerate={() => handleRegenerateField('suggestedPinnedComment')}
                regenerating={regeneratingField === 'suggestedPinnedComment'}
              />
              <div className="flex gap-2">
                <div className="flex-1">
                  <Input
                    id="pinned-comment"
                    value={form.suggestedPinnedComment}
                    onChange={(e) =>
                      markFieldEdited('suggestedPinnedComment', {
                        suggestedPinnedComment: e.target.value,
                      })
                    }
                    placeholder="Copy-ready viewer question"
                  />
                </div>
                <Button
                  variant="secondary"
                  size="md"
                  onClick={() => copyText('comment', form.suggestedPinnedComment)}
                  disabled={!form.suggestedPinnedComment}
                  aria-label="Copy suggested pinned comment"
                >
                  {copiedKey === 'comment' ? (
                    <Check className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                </Button>
              </div>
            </div>
          </div>

          {/* Thumbnail Ideas */}
          <div className="grid gap-4 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <FieldLabelRow
                label="Thumbnail Text Idea"
                isEdited={Boolean(form.editedFields.thumbnailText)}
                onRegenerate={() => handleRegenerateField('thumbnailText')}
                regenerating={regeneratingField === 'thumbnailText'}
              />
              <Input
                id="thumbnail-text"
                value={form.thumbnailText}
                onChange={(e) =>
                  markFieldEdited('thumbnailText', { thumbnailText: e.target.value })
                }
                placeholder="2–4 punchy words"
              />
            </div>
            <div className="space-y-1.5">
              <FieldLabelRow
                label="Thumbnail Visual Concept"
                isEdited={Boolean(form.editedFields.thumbnailConcept)}
                onRegenerate={() => handleRegenerateField('thumbnailConcept')}
                regenerating={regeneratingField === 'thumbnailConcept'}
              />
              <Textarea
                id="thumbnail-concept"
                rows={2}
                value={form.thumbnailConcept}
                onChange={(e) =>
                  markFieldEdited('thumbnailConcept', {
                    thumbnailConcept: e.target.value,
                  })
                }
                placeholder="Visual framing and contrast suggestion"
              />
            </div>
          </div>

          {/* Collapsible Advanced Settings */}
          <div className="rounded-xl border border-zinc-200 bg-zinc-50/70">
            <button
              type="button"
              onClick={() => setAdvancedOpen((prev) => !prev)}
              className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-zinc-800 cursor-pointer"
            >
              <span>Advanced Settings</span>
              {advancedOpen ? (
                <ChevronUp className="h-4 w-4 text-zinc-500" />
              ) : (
                <ChevronDown className="h-4 w-4 text-zinc-500" />
              )}
            </button>
            {advancedOpen ? (
              <div className="grid gap-4 border-t border-zinc-200 p-4 sm:grid-cols-2">
                <Select
                  id="audience"
                  label="Audience"
                  value={String(form.madeForKids)}
                  onChange={(e) =>
                    markFieldEdited('madeForKids', {
                      madeForKids: e.target.value === 'true',
                    })
                  }
                  options={[
                    { value: 'false', label: 'No, it is not made for kids' },
                    { value: 'true', label: 'Yes, it is made for kids' },
                  ]}
                />

                <div className="space-y-1.5">
                  <FieldLabelRow
                    label="YouTube Category"
                    isEdited={Boolean(form.editedFields.suggestedCategory)}
                    onRegenerate={() => handleRegenerateField('suggestedCategory')}
                    regenerating={regeneratingField === 'suggestedCategory'}
                  />
                  <Select
                    id="category"
                    value={form.categoryId}
                    onChange={(e) => {
                      const found = YOUTUBE_CATEGORIES.find(
                        (c) => c.id === e.target.value
                      );
                      markFieldEdited('suggestedCategory', {
                        categoryId: e.target.value,
                        categoryName: found?.name || 'Education',
                      });
                    }}
                    options={YOUTUBE_CATEGORIES.map((c) => ({
                      value: c.id,
                      label: c.name,
                    }))}
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <FieldLabelRow
                    label="Optional Chapters (for longer videos)"
                    isEdited={Boolean(form.editedFields.chapters)}
                    onRegenerate={() => handleRegenerateField('chapters')}
                    regenerating={regeneratingField === 'chapters'}
                  />
                  <Textarea
                    id="chapters"
                    rows={3}
                    value={form.chaptersText}
                    onChange={(e) =>
                      markFieldEdited('chapters', { chaptersText: e.target.value })
                    }
                    placeholder="00:00 Introduction"
                  />
                </div>
              </div>
            ) : null}
          </div>

          <div className="flex justify-end border-t border-zinc-100 pt-4">
            <Button
              variant="secondary"
              onClick={handleSaveMetadata}
              loading={saving}
              disabled={!project?.id}
            >
              <Save className="h-4 w-4" />
              <span>Save as Draft</span>
            </Button>
          </div>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={overwriteDialogOpen}
        onClose={() => setOverwriteDialogOpen(false)}
        onConfirm={() => {
          setOverwriteDialogOpen(false);
          runGeneration(false);
        }}
        title="Protect your manual edits?"
        description="You have manually edited some fields. Choose Keep Manual Edits to refresh only unedited suggestions, or replace everything."
        confirmLabel="Keep Manual Edits & Refresh"
        cancelLabel="Cancel"
      >
        <div className="flex justify-end pt-2">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setOverwriteDialogOpen(false);
              runGeneration(true);
            }}
          >
            Replace All Fields Instead
          </Button>
        </div>
      </ConfirmDialog>
    </div>
  );
}
