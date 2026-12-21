import { z } from 'zod';

export const YOUTUBE_CATEGORIES = [
  { id: '27', name: 'Education' },
  { id: '28', name: 'Science & Technology' },
  { id: '24', name: 'Entertainment' },
  { id: '1', name: 'Film & Animation' },
  { id: '20', name: 'Gaming' },
  { id: '22', name: 'People & Blogs' },
  { id: '26', name: 'Howto & Style' },
  { id: '25', name: 'News & Politics' },
];

export const contentAnalysisSchema = z.object({
  mainSubject: z.string().trim().min(1),
  mainMessage: z.string().trim().min(1),
  importantFacts: z.array(z.string().trim().min(1)).default([]),
  targetAudience: z.string().trim().min(1),
  contentCategory: z.string().trim().min(1),
  tone: z.string().trim().min(1),
  detectedFormat: z.enum(['shorts', 'standard', 'square']).default('shorts'),
  potentiallyMisleadingClaims: z.array(z.string().trim().min(1)).default([]),
  keyEntitiesAndTerminology: z.array(z.string().trim().min(1)).default([]),
  canonVsTheoryNotes: z.string().trim().default(''),
  suggestedMadeForKids: z.boolean().default(false),
});

export const metadataPackageSchema = z.object({
  titleOptions: z.array(z.string().trim().min(1)).min(3).max(6),
  shortDescription: z.string().trim().min(1),
  longDescription: z.string().trim().min(1),
  hashtags: z.array(z.string().trim().min(1)).default([]),
  searchTags: z.array(z.string().trim().min(1)).default([]),
  suggestedCategory: z.object({
    id: z.string().trim().min(1),
    name: z.string().trim().min(1),
  }),
  suggestedPlaylistName: z.string().trim().default(''),
  thumbnailText: z.string().trim().default(''),
  thumbnailConcept: z.string().trim().default(''),
  suggestedPinnedComment: z.string().trim().default(''),
  chapters: z
    .array(
      z.object({
        timestamp: z.string().trim().min(1),
        title: z.string().trim().min(1),
      })
    )
    .default([]),
});

export const CONTENT_ANALYSIS_GEMINI_SCHEMA = {
  type: 'OBJECT',
  properties: {
    mainSubject: { type: 'STRING' },
    mainMessage: { type: 'STRING' },
    importantFacts: { type: 'ARRAY', items: { type: 'STRING' } },
    targetAudience: { type: 'STRING' },
    contentCategory: { type: 'STRING' },
    tone: { type: 'STRING' },
    detectedFormat: { type: 'STRING', enum: ['shorts', 'standard', 'square'] },
    potentiallyMisleadingClaims: { type: 'ARRAY', items: { type: 'STRING' } },
    keyEntitiesAndTerminology: { type: 'ARRAY', items: { type: 'STRING' } },
    canonVsTheoryNotes: { type: 'STRING' },
    suggestedMadeForKids: { type: 'BOOLEAN' },
  },
  required: [
    'mainSubject',
    'mainMessage',
    'importantFacts',
    'targetAudience',
    'contentCategory',
    'tone',
    'detectedFormat',
    'potentiallyMisleadingClaims',
    'keyEntitiesAndTerminology',
    'canonVsTheoryNotes',
    'suggestedMadeForKids',
  ],
};

export const METADATA_PACKAGE_GEMINI_SCHEMA = {
  type: 'OBJECT',
  properties: {
    titleOptions: { type: 'ARRAY', items: { type: 'STRING' } },
    shortDescription: { type: 'STRING' },
    longDescription: { type: 'STRING' },
    hashtags: { type: 'ARRAY', items: { type: 'STRING' } },
    searchTags: { type: 'ARRAY', items: { type: 'STRING' } },
    suggestedCategory: {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING' },
        name: { type: 'STRING' },
      },
      required: ['id', 'name'],
    },
    suggestedPlaylistName: { type: 'STRING' },
    thumbnailText: { type: 'STRING' },
    thumbnailConcept: { type: 'STRING' },
    suggestedPinnedComment: { type: 'STRING' },
    chapters: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          timestamp: { type: 'STRING' },
          title: { type: 'STRING' },
        },
        required: ['timestamp', 'title'],
      },
    },
  },
  required: [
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
  ],
};

export const REGENERATABLE_FIELDS = [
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
];

export const SINGLE_FIELD_ZOD_SCHEMAS = {
  titleOptions: z.object({ titleOptions: z.array(z.string().trim().min(1)).min(3).max(6) }),
  shortDescription: z.object({ shortDescription: z.string().trim().min(1) }),
  longDescription: z.object({ longDescription: z.string().trim().min(1) }),
  hashtags: z.object({ hashtags: z.array(z.string().trim().min(1)).min(1) }),
  searchTags: z.object({ searchTags: z.array(z.string().trim().min(1)).min(1) }),
  suggestedCategory: z.object({
    suggestedCategory: z.object({
      id: z.string().trim().min(1),
      name: z.string().trim().min(1),
    }),
  }),
  suggestedPlaylistName: z.object({ suggestedPlaylistName: z.string().trim().min(1) }),
  thumbnailText: z.object({ thumbnailText: z.string().trim().min(1) }),
  thumbnailConcept: z.object({ thumbnailConcept: z.string().trim().min(1) }),
  suggestedPinnedComment: z.object({ suggestedPinnedComment: z.string().trim().min(1) }),
  chapters: z.object({
    chapters: z.array(
      z.object({
        timestamp: z.string().trim().min(1),
        title: z.string().trim().min(1),
      })
    ),
  }),
};

export const SINGLE_FIELD_GEMINI_SCHEMAS = {
  titleOptions: {
    type: 'OBJECT',
    properties: { titleOptions: { type: 'ARRAY', items: { type: 'STRING' } } },
    required: ['titleOptions'],
  },
  shortDescription: {
    type: 'OBJECT',
    properties: { shortDescription: { type: 'STRING' } },
    required: ['shortDescription'],
  },
  longDescription: {
    type: 'OBJECT',
    properties: { longDescription: { type: 'STRING' } },
    required: ['longDescription'],
  },
  hashtags: {
    type: 'OBJECT',
    properties: { hashtags: { type: 'ARRAY', items: { type: 'STRING' } } },
    required: ['hashtags'],
  },
  searchTags: {
    type: 'OBJECT',
    properties: { searchTags: { type: 'ARRAY', items: { type: 'STRING' } } },
    required: ['searchTags'],
  },
  suggestedCategory: {
    type: 'OBJECT',
    properties: {
      suggestedCategory: METADATA_PACKAGE_GEMINI_SCHEMA.properties.suggestedCategory,
    },
    required: ['suggestedCategory'],
  },
  suggestedPlaylistName: {
    type: 'OBJECT',
    properties: { suggestedPlaylistName: { type: 'STRING' } },
    required: ['suggestedPlaylistName'],
  },
  thumbnailText: {
    type: 'OBJECT',
    properties: { thumbnailText: { type: 'STRING' } },
    required: ['thumbnailText'],
  },
  thumbnailConcept: {
    type: 'OBJECT',
    properties: { thumbnailConcept: { type: 'STRING' } },
    required: ['thumbnailConcept'],
  },
  suggestedPinnedComment: {
    type: 'OBJECT',
    properties: { suggestedPinnedComment: { type: 'STRING' } },
    required: ['suggestedPinnedComment'],
  },
  chapters: {
    type: 'OBJECT',
    properties: { chapters: METADATA_PACKAGE_GEMINI_SCHEMA.properties.chapters },
    required: ['chapters'],
  },
};

/**
 * Enforces YouTube metadata constraints (title <= 100 chars, combined tags <= 500 chars,
 * deduplicated #hashtags, description <= 5000 chars).
 */
export function normalizeMetadataPackage(pkg, videoFormat = 'shorts') {
  const titleOptions = (pkg.titleOptions || [])
    .map((t) => t.trim().slice(0, 100))
    .filter(Boolean)
    .slice(0, 5);

  const seenTags = new Set();
  const hashtags = [];
  for (const rawTag of pkg.hashtags || []) {
    const clean = rawTag.replace(/\s+/g, '').replace(/^#+/, '');
    if (!clean) continue;
    const formatted = `#${clean}`;
    const key = formatted.toLowerCase();
    if (!seenTags.has(key)) {
      seenTags.add(key);
      hashtags.push(formatted);
    }
  }
  if (videoFormat === 'shorts' && !seenTags.has('#shorts')) {
    hashtags.unshift('#Shorts');
  }

  const searchTags = [];
  const seenKeywords = new Set();
  let totalChars = 0;
  for (const rawKw of pkg.searchTags || []) {
    const kw = rawKw.trim();
    if (!kw) continue;
    const key = kw.toLowerCase();
    if (seenKeywords.has(key)) continue;
    const addedLen = searchTags.length === 0 ? kw.length : kw.length + 1;
    if (totalChars + addedLen > 500) break;
    seenKeywords.add(key);
    searchTags.push(kw);
    totalChars += addedLen;
  }

  return {
    titleOptions,
    shortDescription: (pkg.shortDescription || '').trim().slice(0, 500),
    longDescription: (pkg.longDescription || '').trim().slice(0, 5000),
    hashtags: hashtags.slice(0, 8),
    searchTags,
    suggestedCategory: pkg.suggestedCategory || { id: '27', name: 'Education' },
    suggestedPlaylistName: (pkg.suggestedPlaylistName || '').trim(),
    thumbnailText: (pkg.thumbnailText || '').trim().slice(0, 80),
    thumbnailConcept: (pkg.thumbnailConcept || '').trim(),
    suggestedPinnedComment: (pkg.suggestedPinnedComment || '').trim(),
    chapters: Array.isArray(pkg.chapters) ? pkg.chapters : [],
  };
}

export const directVideoMetadataSchema = z.object({
  title: z.string().trim().min(1),
  alternateTitles: z.array(z.string().trim().min(1)).default([]),
  description: z.string().trim().min(1),
  hashtags: z.array(z.string().trim().min(1)).default([]),
  tags: z.array(z.string().trim().min(1)).default([]),
  categoryId: z.string().trim().min(1),
  categoryName: z.string().trim().min(1),
  madeForKids: z.boolean().default(false),
  audienceReason: z.string().trim().default(''),
  thumbnailText: z.string().trim().default(''),
  thumbnailConcept: z.string().trim().default(''),
  pinnedComment: z.string().trim().default(''),
  contentSummary: z.string().trim().min(1),
  needsVerification: z.string().trim().default(''),
});

export const DIRECT_VIDEO_METADATA_GEMINI_SCHEMA = {
  type: 'OBJECT',
  properties: {
    title: { type: 'STRING' },
    alternateTitles: { type: 'ARRAY', items: { type: 'STRING' } },
    description: { type: 'STRING' },
    hashtags: { type: 'ARRAY', items: { type: 'STRING' } },
    tags: { type: 'ARRAY', items: { type: 'STRING' } },
    categoryId: { type: 'STRING' },
    categoryName: { type: 'STRING' },
    madeForKids: { type: 'BOOLEAN' },
    audienceReason: { type: 'STRING' },
    thumbnailText: { type: 'STRING' },
    thumbnailConcept: { type: 'STRING' },
    pinnedComment: { type: 'STRING' },
    contentSummary: { type: 'STRING' },
    needsVerification: { type: 'STRING' },
  },
  required: [
    'title',
    'alternateTitles',
    'description',
    'hashtags',
    'tags',
    'categoryId',
    'categoryName',
    'madeForKids',
    'audienceReason',
    'thumbnailText',
    'thumbnailConcept',
    'pinnedComment',
    'contentSummary',
    'needsVerification',
  ],
};

/**
 * Normalizes Gemini multimodal direct-video metadata to enforce YouTube limits cleanly.
 */
export function normalizeDirectVideoMetadata(pkg, videoFormat = 'shorts') {
  const title = (pkg.title || '').trim().slice(0, 100);
  const alternateTitles = (pkg.alternateTitles || [])
    .map((t) => t.trim().slice(0, 100))
    .filter((t) => t && t.toLowerCase() !== title.toLowerCase())
    .slice(0, 3);

  const seenHash = new Set();
  const hashtags = [];
  for (const rawTag of pkg.hashtags || []) {
    const clean = rawTag.replace(/\s+/g, '').replace(/^#+/, '');
    if (!clean) continue;
    const formatted = `#${clean}`;
    const key = formatted.toLowerCase();
    if (!seenHash.has(key)) {
      seenHash.add(key);
      hashtags.push(formatted);
    }
  }
  if (videoFormat === 'shorts' && !seenHash.has('#shorts')) {
    hashtags.unshift('#Shorts');
  }

  const tags = [];
  const seenKw = new Set();
  let totalChars = 0;
  for (const rawKw of pkg.tags || []) {
    const kw = rawKw.trim().replace(/^#+/, '');
    if (!kw) continue;
    const key = kw.toLowerCase();
    if (seenKw.has(key)) continue;
    const addedLen = tags.length === 0 ? kw.length : kw.length + 1;
    if (totalChars + addedLen > 500) break;
    seenKw.add(key);
    tags.push(kw);
    totalChars += addedLen;
  }

  const matchedCat =
    YOUTUBE_CATEGORIES.find((c) => c.id === String(pkg.categoryId || '').trim()) ||
    YOUTUBE_CATEGORIES.find(
      (c) => c.name.toLowerCase() === String(pkg.categoryName || '').trim().toLowerCase()
    ) ||
    YOUTUBE_CATEGORIES[0];

  return {
    title,
    alternateTitles,
    description: (pkg.description || '').trim().slice(0, 5000),
    hashtags: hashtags.slice(0, 8),
    tags,
    categoryId: matchedCat.id,
    categoryName: matchedCat.name,
    madeForKids: Boolean(pkg.madeForKids),
    audienceReason: (pkg.audienceReason || '').trim(),
    thumbnailText: (pkg.thumbnailText || '').trim().slice(0, 80),
    thumbnailConcept: (pkg.thumbnailConcept || '').trim(),
    pinnedComment: (pkg.pinnedComment || '').trim(),
    contentSummary: (pkg.contentSummary || '').trim(),
    needsVerification: (pkg.needsVerification || '').trim(),
  };
}
