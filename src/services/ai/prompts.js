import { YOUTUBE_CATEGORIES } from '@/services/ai/schemas';

export const SYSTEM_INSTRUCTION = `You are the editorial AI assistant inside Creator Studio, helping a YouTube creator prepare video metadata cleanly and truthfully.

Strict Rules:
1. Ground every title, description, fact, and tag ONLY in the provided script, topic notes, and video specs.
2. NEVER invent statistics, dates, citations, quotes, or claims not present in the source material.
3. For fictional stories, movies, comics, or fan theories (e.g., Marvel theories), clearly distinguish official canon from fan theories or speculation in descriptions and analysis notes.
4. Keep descriptions natural, informative, and free of keyword stuffing.
5. For YouTube Shorts (vertical or square <= 180 seconds), write punchy, curiosity-driven hooks under 100 characters for titles and include #Shorts in hashtags.
6. Keep thumbnailText concise (2 to 5 high-impact words).
7. Return strictly valid JSON matching the requested schema.`;

export function buildSourceContextBlock({ project, video, script }) {
  const lines = [];

  lines.push('=== PRIORITY 1: VIDEO SCRIPT ===');
  lines.push(script?.content?.trim() ? script.content.trim() : '(No script provided)');

  lines.push('\n=== PRIORITY 2: CREATOR TOPIC & NOTES ===');
  lines.push(project?.user_context?.trim() ? project.user_context.trim() : '(None provided)');

  lines.push('\n=== PRIORITY 3: VIDEO TECHNICAL DETAILS ===');
  lines.push(`Working Title: ${project?.title || 'Untitled'}`);
  lines.push(`Format Classification: ${project?.video_format || 'shorts'}`);
  if (video) {
    lines.push(`Filename: ${video.original_filename}`);
    if (video.duration_seconds !== null && video.duration_seconds !== undefined) {
      lines.push(`Duration: ${video.duration_seconds} seconds`);
    }
    if (video.width && video.height) {
      lines.push(`Resolution: ${video.width}x${video.height} (${video.aspect_ratio || 'unknown'})`);
    }
    if (video.fps) {
      lines.push(`Frame Rate: ${video.fps} FPS`);
    }
  }

  lines.push('\n=== AVAILABLE YOUTUBE CATEGORIES ===');
  lines.push(YOUTUBE_CATEGORIES.map((c) => `${c.id}: ${c.name}`).join(', '));

  return lines.join('\n');
}

export function buildAnalysisPrompt(contextInput) {
  return `Analyse the video source material below and extract its subject, core message, verifiable facts from the script, target audience, tone, key entities, any claims needing clarification, and whether fictional canon vs. theory distinction is needed.

${buildSourceContextBlock(contextInput)}`;
}

export function buildMetadataPrompt(contextInput, analysis) {
  const isLongVideo =
    contextInput?.video?.duration_seconds &&
    Number(contextInput.video.duration_seconds) > 180;

  return `Using the grounded source material and content analysis below, generate a complete YouTube publishing metadata package.
- Provide 3 to 5 distinct, compelling title options (each <= 100 characters).
- Write a concise shortDescription (1-2 punchy sentences) and a helpful longDescription preserving full context without keyword stuffing.
- Suggest 3 to 5 relevant hashtags${contextInput?.project?.video_format === 'shorts' ? ' (including #Shorts)' : ''}.
- Suggest focused searchTags (combined length under 500 characters).
- Pick the best YouTube category ID & name from the list.
- Suggest a logical playlist name, punchy thumbnail text (2-5 words), visual thumbnail concept, and an engaging pinned comment question.
- ${isLongVideo ? 'Include clear timestamp chapters based on script structure.' : 'Leave chapters as an empty array [] since this is a short video.'}

=== CONTENT ANALYSIS ===
${JSON.stringify(analysis, null, 2)}

${buildSourceContextBlock(contextInput)}`;
}

export function buildRegenerateFieldPrompt(contextInput, currentMetadata, fieldName) {
  return `Regenerate ONLY the "${fieldName}" field for this video so it is fresh, clear, and aligned with the existing metadata and source script. Keep all facts strictly grounded in the script/notes.

=== CURRENT METADATA ===
Selected Title: ${currentMetadata?.selected_title || ''}
Short Description: ${currentMetadata?.short_description || ''}
Category: ${currentMetadata?.category_name || ''}

${buildSourceContextBlock(contextInput)}`;
}

export const DIRECT_VIDEO_SYSTEM_INSTRUCTION = `You are the editorial AI assistant inside Creator Studio, analysing a real uploaded video (both visuals and audio) to prepare complete, truthful YouTube metadata.

Strict Rules:
1. Base EVERY title, description, fact, tag, audience suggestion, and summary strictly on what you actually see and hear in the attached video file.
2. NEVER invent facts, numbers, dates, names, quotes, or claims not observed in the video.
3. Do NOT guess the topic from the filename alone. If part of the video is unclear or contains speculation/fan theory (e.g., Marvel or fiction theories), note that explicitly in "needsVerification" and distinguish canon from theory in the description.
4. Keep descriptions natural, clear, and free of keyword stuffing.
5. For YouTube Shorts (vertical or square <= 180 seconds), write punchy hook-driven titles (<= 100 chars) and include #Shorts in hashtags.
6. Keep thumbnailText concise (2 to 5 high-impact words) and describe a strong thumbnailConcept grounded in real visuals from the video.
7. Return strictly valid JSON matching the requested schema.`;

export function buildDirectVideoAnalysisPrompt({
  durationSeconds,
  width,
  height,
  aspectRatio,
  videoFormat = 'shorts',
  userNote = '',
} = {}) {
  const details = [];
  details.push(`Format classification: ${videoFormat}`);
  if (durationSeconds !== null && durationSeconds !== undefined) {
    details.push(`Duration: ${Math.round(Number(durationSeconds))} seconds`);
  }
  if (width && height) {
    details.push(`Resolution: ${width}x${height}${aspectRatio ? ` (${aspectRatio})` : ''}`);
  }

  return `Watch and listen closely to the attached video, then generate a complete YouTube publishing metadata package strictly grounded in what happens in the video.

Required fields:
- title: One compelling, accurate title (<= 100 characters)
- alternateTitles: 2 to 3 distinct alternate title options (<= 100 characters each)
- description: Natural, helpful description summarizing what viewers will learn or see (no keyword stuffing)
- hashtags: 3 to 5 relevant hashtags${videoFormat === 'shorts' ? ' (must include #Shorts)' : ''}
- tags: Focused search tags (combined length under 500 characters)
- categoryId & categoryName: Best matching category from the list below
- madeForKids: true ONLY if specifically aimed at children under 13, otherwise false
- audienceReason: Brief one-sentence explanation for the audience suggestion
- thumbnailText: 2 to 5 punchy words for a thumbnail overlay
- thumbnailConcept: Clear visual idea referencing actual imagery/scenes from the video
- pinnedComment: An engaging question/comment tied to the video's topic
- contentSummary: Concise 1-2 sentence summary of what you actually saw and heard in the video
- needsVerification: Empty string "" if straightforward, or a brief note if any claim needs creator review or distinguishes theory/fiction from canon

=== VIDEO TECHNICAL SPECS ===
${details.join('\n')}
${userNote?.trim() ? `\n=== OPTIONAL CREATOR NOTE ===\n${userNote.trim()}` : ''}

=== AVAILABLE YOUTUBE CATEGORIES ===
${YOUTUBE_CATEGORIES.map((c) => `${c.id}: ${c.name}`).join(', ')}`;
}
