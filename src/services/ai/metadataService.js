import crypto from 'node:crypto';
import { withTransaction } from '@/lib/db/database';
import { getProjectById } from '@/services/projects/projectService';
import { getAiProvider } from '@/services/ai/provider';
import {
  normalizeMetadataPackage,
  REGENERATABLE_FIELDS,
} from '@/services/ai/schemas';

export class MissingContextError extends Error {
  constructor(message) {
    super(
      message ||
        'Please paste a script or add brief topic notes before generating video details.'
    );
    this.name = 'MissingContextError';
    this.code = 'NEEDS_CONTEXT';
  }
}

export class ProjectNotFoundError extends Error {
  constructor() {
    super('Project not found.');
    this.name = 'ProjectNotFoundError';
    this.code = 'NOT_FOUND';
  }
}

const METADATA_EDIT_FIELDS = [
  'selectedTitle',
  'titleOptions',
  'shortDescription',
  'longDescription',
  'hashtags',
  'searchTags',
  'suggestedCategory',
  'suggestedPlaylistName',
  'thumbnailText',
  'thumbnailConcept',
  'suggestedPinnedComment',
  'chapters',
  'madeForKids',
];

function hasSufficientContext(project) {
  const hasScript = typeof project.script_text === 'string' && project.script_text.trim().length > 0;
  const hasNotes = typeof project.user_context === 'string' && project.user_context.trim().length > 0;
  return hasScript || hasNotes;
}

function buildContextInput(project) {
  return {
    project,
    video: project.video,
    script: {
      content: project.script_text,
      source: project.script_source,
    },
  };
}

function upsertMetadataRow(tx, projectId, record) {
  tx.prepare(
    `INSERT INTO video_metadata (
       id, project_id, selected_title, title_options, short_description, long_description,
       hashtags, search_tags, category_id, category_name,
       suggested_playlist_id, suggested_playlist_name,
       thumbnail_text, thumbnail_concept, pinned_comment, chapters,
       made_for_kids, edited_fields, ai_provider, ai_model
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(project_id) DO UPDATE SET
       selected_title = excluded.selected_title,
       title_options = excluded.title_options,
       short_description = excluded.short_description,
       long_description = excluded.long_description,
       hashtags = excluded.hashtags,
       search_tags = excluded.search_tags,
       category_id = excluded.category_id,
       category_name = excluded.category_name,
       suggested_playlist_id = excluded.suggested_playlist_id,
       suggested_playlist_name = excluded.suggested_playlist_name,
       thumbnail_text = excluded.thumbnail_text,
       thumbnail_concept = excluded.thumbnail_concept,
       pinned_comment = excluded.pinned_comment,
       chapters = excluded.chapters,
       made_for_kids = excluded.made_for_kids,
       edited_fields = excluded.edited_fields,
       ai_provider = excluded.ai_provider,
       ai_model = excluded.ai_model,
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
  ).run(
    record.id || crypto.randomUUID(),
    projectId,
    record.selectedTitle ?? null,
    JSON.stringify(record.titleOptions || []),
    record.shortDescription ?? null,
    record.longDescription ?? null,
    JSON.stringify(record.hashtags || []),
    JSON.stringify(record.searchTags || []),
    record.categoryId ?? null,
    record.categoryName ?? null,
    record.suggestedPlaylistId ?? null,
    record.suggestedPlaylistName ?? null,
    record.thumbnailText ?? null,
    record.thumbnailConcept ?? null,
    record.pinnedComment ?? null,
    JSON.stringify(record.chapters || []),
    record.madeForKids ? 1 : 0,
    JSON.stringify(record.editedFields || {}),
    record.aiProvider ?? null,
    record.aiModel ?? null
  );
}

/**
 * Runs grounded content understanding ONLY and persists `projects.ai_analysis`.
 */
export async function analyzeProjectContext({
  projectId,
  providerOverride,
  dbPath,
}) {
  const project = getProjectById(projectId, dbPath);
  if (!project) throw new ProjectNotFoundError();
  if (!hasSufficientContext(project)) throw new MissingContextError();

  const provider = getAiProvider(providerOverride);
  const analysis = await provider.analyseVideoContext(buildContextInput(project));

  withTransaction((tx) => {
    tx.prepare(
      `UPDATE projects
       SET ai_analysis = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`
    ).run(JSON.stringify(analysis), projectId);
  }, dbPath);

  return {
    analysis,
    project: getProjectById(projectId, dbPath),
  };
}

/**
 * Generates a full YouTube metadata package while protecting any manually edited fields
 * unless `overwriteEditedFields` is explicitly true.
 */
export async function generateProjectMetadata({
  projectId,
  overwriteEditedFields = false,
  providerOverride,
  dbPath,
}) {
  const project = getProjectById(projectId, dbPath);
  if (!project) throw new ProjectNotFoundError();
  if (!hasSufficientContext(project)) throw new MissingContextError();

  const provider = getAiProvider(providerOverride);
  const contextInput = buildContextInput(project);

  const analysis = await provider.analyseVideoContext(contextInput);
  const generated = await provider.generateCompleteMetadata(contextInput, analysis);

  const existing = project.metadata;
  const existingEdited = existing?.edited_fields || {};
  const preservedEditedFields = [];

  const nextEditedFields = overwriteEditedFields ? {} : { ...existingEdited };

  const resolveField = (fieldKey, existingVal, generatedVal) => {
    if (!overwriteEditedFields && existing && existingEdited[fieldKey]) {
      preservedEditedFields.push(fieldKey);
      return existingVal;
    }
    if (overwriteEditedFields) {
      delete nextEditedFields[fieldKey];
    }
    return generatedVal;
  };

  const titleOptions = resolveField(
    'titleOptions',
    existing?.title_options || [],
    generated.titleOptions
  );
  const selectedTitle = resolveField(
    'selectedTitle',
    existing?.selected_title || '',
    generated.titleOptions[0] || project.title
  );
  const shortDescription = resolveField(
    'shortDescription',
    existing?.short_description || '',
    generated.shortDescription
  );
  const longDescription = resolveField(
    'longDescription',
    existing?.long_description || '',
    generated.longDescription
  );
  const hashtags = resolveField(
    'hashtags',
    existing?.hashtags || [],
    generated.hashtags
  );
  const searchTags = resolveField(
    'searchTags',
    existing?.search_tags || [],
    generated.searchTags
  );
  const category = resolveField(
    'suggestedCategory',
    existing?.category_id
      ? { id: existing.category_id, name: existing.category_name }
      : generated.suggestedCategory,
    generated.suggestedCategory
  );
  const suggestedPlaylistName = resolveField(
    'suggestedPlaylistName',
    existing?.suggested_playlist_name || '',
    generated.suggestedPlaylistName
  );
  const thumbnailText = resolveField(
    'thumbnailText',
    existing?.thumbnail_text || '',
    generated.thumbnailText
  );
  const thumbnailConcept = resolveField(
    'thumbnailConcept',
    existing?.thumbnail_concept || '',
    generated.thumbnailConcept
  );
  const pinnedComment = resolveField(
    'suggestedPinnedComment',
    existing?.pinned_comment || '',
    generated.suggestedPinnedComment
  );
  const chapters = resolveField(
    'chapters',
    existing?.chapters || [],
    generated.chapters
  );
  const madeForKids = resolveField(
    'madeForKids',
    Boolean(existing?.made_for_kids),
    Boolean(analysis.suggestedMadeForKids)
  );

  withTransaction((tx) => {
    const nextStatus =
      project.status === 'Draft' && project.video && selectedTitle
        ? 'Ready'
        : project.status;

    tx.prepare(
      `UPDATE projects
       SET ai_analysis = ?, status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`
    ).run(JSON.stringify(analysis), nextStatus, projectId);

    upsertMetadataRow(tx, projectId, {
      id: existing?.id,
      selectedTitle,
      titleOptions,
      shortDescription,
      longDescription,
      hashtags,
      searchTags,
      categoryId: category?.id || '27',
      categoryName: category?.name || 'Education',
      suggestedPlaylistId: existing?.suggested_playlist_id || null,
      suggestedPlaylistName,
      thumbnailText,
      thumbnailConcept,
      pinnedComment,
      chapters,
      madeForKids,
      editedFields: nextEditedFields,
      aiProvider: provider.id,
      aiModel: provider.model,
    });
  }, dbPath);

  return {
    analysis,
    preservedEditedFields,
    project: getProjectById(projectId, dbPath),
  };
}

/**
 * Regenerates a single metadata field without altering any other field or user edits.
 */
export async function regenerateProjectMetadataField({
  projectId,
  fieldName,
  providerOverride,
  dbPath,
}) {
  if (!REGENERATABLE_FIELDS.includes(fieldName)) {
    throw new Error(`Unsupported metadata field: ${fieldName}`);
  }

  const project = getProjectById(projectId, dbPath);
  if (!project) throw new ProjectNotFoundError();
  if (!hasSufficientContext(project)) throw new MissingContextError();

  const provider = getAiProvider(providerOverride);
  const existing = project.metadata || {};
  const nextValue = await provider.regenerateField(
    buildContextInput(project),
    existing,
    fieldName
  );

  const nextEditedFields = { ...(existing.edited_fields || {}) };
  delete nextEditedFields[fieldName];

  const record = {
    id: existing.id,
    selectedTitle:
      fieldName === 'titleOptions' && !nextEditedFields.selectedTitle
        ? nextValue[0] || existing.selected_title
        : existing.selected_title || project.title,
    titleOptions: fieldName === 'titleOptions' ? nextValue : existing.title_options || [],
    shortDescription:
      fieldName === 'shortDescription' ? nextValue : existing.short_description || '',
    longDescription:
      fieldName === 'longDescription' ? nextValue : existing.long_description || '',
    hashtags: fieldName === 'hashtags' ? nextValue : existing.hashtags || [],
    searchTags: fieldName === 'searchTags' ? nextValue : existing.search_tags || [],
    categoryId:
      fieldName === 'suggestedCategory' ? nextValue.id : existing.category_id || '27',
    categoryName:
      fieldName === 'suggestedCategory'
        ? nextValue.name
        : existing.category_name || 'Education',
    suggestedPlaylistId: existing.suggested_playlist_id || null,
    suggestedPlaylistName:
      fieldName === 'suggestedPlaylistName'
        ? nextValue
        : existing.suggested_playlist_name || '',
    thumbnailText:
      fieldName === 'thumbnailText' ? nextValue : existing.thumbnail_text || '',
    thumbnailConcept:
      fieldName === 'thumbnailConcept' ? nextValue : existing.thumbnail_concept || '',
    pinnedComment:
      fieldName === 'suggestedPinnedComment' ? nextValue : existing.pinned_comment || '',
    chapters: fieldName === 'chapters' ? nextValue : existing.chapters || [],
    madeForKids: Boolean(existing.made_for_kids),
    editedFields: nextEditedFields,
    aiProvider: provider.id,
    aiModel: provider.model,
  };

  withTransaction((tx) => {
    upsertMetadataRow(tx, projectId, record);
  }, dbPath);

  return {
    fieldName,
    value: nextValue,
    project: getProjectById(projectId, dbPath),
  };
}

/**
 * Saves manual creator edits to SQLite `video_metadata` and marks touched fields
 * in `edited_fields` so AI regeneration never overwrites them silently.
 */
export function saveManualMetadataEdits({ projectId, updates, dbPath }) {
  const project = getProjectById(projectId, dbPath);
  if (!project) throw new ProjectNotFoundError();

  const existing = project.metadata || {};
  const nextEditedFields = { ...(existing.edited_fields || {}) };

  for (const key of METADATA_EDIT_FIELDS) {
    if (updates[key] !== undefined) {
      nextEditedFields[key] = true;
    }
  }

  const normalized = normalizeMetadataPackage(
    {
      titleOptions: updates.titleOptions ?? existing.title_options ?? ['Untitled'],
      shortDescription: updates.shortDescription ?? existing.short_description ?? 'Draft',
      longDescription: updates.longDescription ?? existing.long_description ?? 'Draft',
      hashtags: updates.hashtags ?? existing.hashtags ?? [],
      searchTags: updates.searchTags ?? existing.search_tags ?? [],
      suggestedCategory: updates.suggestedCategory ?? {
        id: existing.category_id || '27',
        name: existing.category_name || 'Education',
      },
      suggestedPlaylistName:
        updates.suggestedPlaylistName ?? existing.suggested_playlist_name ?? '',
      thumbnailText: updates.thumbnailText ?? existing.thumbnail_text ?? '',
      thumbnailConcept: updates.thumbnailConcept ?? existing.thumbnail_concept ?? '',
      suggestedPinnedComment:
        updates.suggestedPinnedComment ?? existing.pinned_comment ?? '',
      chapters: updates.chapters ?? existing.chapters ?? [],
    },
    project.video_format
  );

  const selectedTitle =
    updates.selectedTitle !== undefined
      ? String(updates.selectedTitle).trim().slice(0, 100)
      : existing.selected_title ?? project.title;

  const madeForKids =
    updates.madeForKids !== undefined
      ? Boolean(updates.madeForKids)
      : Boolean(existing.made_for_kids);

  withTransaction((tx) => {
    const nextStatus =
      project.status === 'Draft' && project.video && selectedTitle
        ? 'Ready'
        : project.status;

    tx.prepare(
      `UPDATE projects
       SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
       WHERE id = ?`
    ).run(nextStatus, projectId);

    upsertMetadataRow(tx, projectId, {
      id: existing.id,
      selectedTitle,
      titleOptions:
        updates.titleOptions !== undefined
          ? normalized.titleOptions
          : existing.title_options || [],
      shortDescription:
        updates.shortDescription !== undefined
          ? String(updates.shortDescription).slice(0, 500)
          : existing.short_description || '',
      longDescription:
        updates.longDescription !== undefined
          ? String(updates.longDescription).slice(0, 5000)
          : existing.long_description || '',
      hashtags:
        updates.hashtags !== undefined ? normalized.hashtags : existing.hashtags || [],
      searchTags:
        updates.searchTags !== undefined
          ? normalized.searchTags
          : existing.search_tags || [],
      categoryId:
        updates.suggestedCategory?.id ?? existing.category_id ?? '27',
      categoryName:
        updates.suggestedCategory?.name ?? existing.category_name ?? 'Education',
      suggestedPlaylistId: existing.suggested_playlist_id || null,
      suggestedPlaylistName:
        updates.suggestedPlaylistName !== undefined
          ? String(updates.suggestedPlaylistName).trim()
          : existing.suggested_playlist_name || '',
      thumbnailText:
        updates.thumbnailText !== undefined
          ? String(updates.thumbnailText).trim().slice(0, 80)
          : existing.thumbnail_text || '',
      thumbnailConcept:
        updates.thumbnailConcept !== undefined
          ? String(updates.thumbnailConcept).trim()
          : existing.thumbnail_concept || '',
      pinnedComment:
        updates.suggestedPinnedComment !== undefined
          ? String(updates.suggestedPinnedComment).trim()
          : existing.pinned_comment || '',
      chapters:
        updates.chapters !== undefined ? normalized.chapters : existing.chapters || [],
      madeForKids,
      editedFields: nextEditedFields,
      aiProvider: existing.ai_provider || null,
      aiModel: existing.ai_model || null,
    });
  }, dbPath);

  return getProjectById(projectId, dbPath);
}
