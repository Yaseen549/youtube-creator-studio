export const PRIVACY_VALUES = ['private', 'unlisted', 'public'];
export const MAX_YOUTUBE_TITLE_LENGTH = 100;
export const MAX_YOUTUBE_DESCRIPTION_LENGTH = 5000;
export const MAX_YOUTUBE_TAGS_TOTAL_CHARS = 500;
export const MIN_SCHEDULE_LEAD_MS = 60 * 1000;

export function isValidTimeZone(timeZone) {
  if (!timeZone || typeof timeZone !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timeZone.trim() }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

function getTimeZoneOffsetMs(date, timeZone) {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(date);
  const map = {};
  for (const part of parts) {
    if (part.type !== 'literal') {
      map[part.type] = Number(part.value);
    }
  }

  const asUtc = Date.UTC(
    map.year,
    map.month - 1,
    map.day,
    map.hour,
    map.minute,
    map.second
  );
  return asUtc - date.getTime();
}

/**
 * Converts local `YYYY-MM-DD` and `HH:MM` inside an IANA timezone into a UTC ISO-8601 string.
 */
export function zonedDateTimeToUtcIso(dateStr, timeStr, timeZone = 'UTC') {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dateStr || '').trim())) {
    return null;
  }
  if (!/^\d{2}:\d{2}(:\d{2})?$/.test(String(timeStr || '').trim())) {
    return null;
  }
  const cleanTz = String(timeZone || 'UTC').trim();
  if (!isValidTimeZone(cleanTz)) {
    return null;
  }

  const [year, month, day] = dateStr.trim().split('-').map(Number);
  const [hour, minute, second = 0] = timeStr.trim().split(':').map(Number);

  // Verify calendar date doesn't roll over (e.g. Feb 30)
  const check = new Date(Date.UTC(year, month - 1, day, hour, minute, second));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day ||
    check.getUTCHours() !== hour ||
    check.getUTCMinutes() !== minute
  ) {
    return null;
  }

  const targetUtcMillis = Date.UTC(year, month - 1, day, hour, minute, second);
  const guess = new Date(targetUtcMillis);
  const offset1 = getTimeZoneOffsetMs(guess, cleanTz);
  const adjusted = new Date(targetUtcMillis - offset1);
  const offset2 = getTimeZoneOffsetMs(adjusted, cleanTz);
  const finalDate =
    offset1 === offset2 ? adjusted : new Date(targetUtcMillis - offset2);

  return finalDate.toISOString();
}

export function normalizeTagsList(rawTags) {
  const source = Array.isArray(rawTags)
    ? rawTags
    : typeof rawTags === 'string'
      ? rawTags.split(',')
      : [];

  const seen = new Set();
  const normalized = [];

  for (const item of source) {
    const clean = String(item || '')
      .trim()
      .replace(/^#+/, '')
      .replace(/[<>]/g, '');
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(clean);
  }

  const totalChars = normalized.reduce((sum, tag) => sum + tag.length, 0);
  return { tags: normalized, totalChars };
}

export function normalizeHashtagsList(rawHashtags) {
  const source = Array.isArray(rawHashtags)
    ? rawHashtags
    : typeof rawHashtags === 'string'
      ? rawHashtags.split(/[\s,]+/)
      : [];

  const seen = new Set();
  const normalized = [];

  for (const item of source) {
    const bare = String(item || '')
      .trim()
      .replace(/^#+/, '')
      .replace(/[^\p{L}\p{N}_]/gu, '');
    if (!bare) continue;
    const tag = `#${bare}`;
    const key = tag.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(tag);
  }

  return normalized;
}

export function buildFinalYouTubeDescription(description = '', hashtags = []) {
  const base = String(description || '').trim();
  const cleanTags = normalizeHashtagsList(hashtags);
  if (cleanTags.length === 0) {
    return base;
  }

  const lowerBase = base.toLowerCase();
  const missing = cleanTags.filter((tag) => !lowerBase.includes(tag.toLowerCase()));
  if (missing.length === 0) {
    return base;
  }

  const hashtagLine = missing.slice(0, 15).join(' ');
  return base ? `${base}\n\n${hashtagLine}` : hashtagLine;
}

/**
 * Validates and normalizes publishing inputs for immediate upload, scheduling, or draft saving.
 */
export function validatePublishInput(
  input = {},
  { now = new Date(), requireProjectId = true } = {}
) {
  const errors = [];

  const projectId = String(input.projectId || '').trim();
  if (requireProjectId && !projectId) {
    errors.push('Select a video project first.');
  }

  const title = String(input.title || '').trim();
  if (!title) {
    errors.push('Enter a video title before publishing.');
  } else if (title.length > MAX_YOUTUBE_TITLE_LENGTH) {
    errors.push(`Video title must be ${MAX_YOUTUBE_TITLE_LENGTH} characters or fewer.`);
  }

  const hashtags = normalizeHashtagsList(input.hashtags);
  const finalDescription = buildFinalYouTubeDescription(input.description, hashtags);
  if (finalDescription.length > MAX_YOUTUBE_DESCRIPTION_LENGTH) {
    errors.push(
      `Description (including hashtags) must be ${MAX_YOUTUBE_DESCRIPTION_LENGTH} characters or fewer.`
    );
  }

  const { tags, totalChars: tagsTotalChars } = normalizeTagsList(input.tags);
  if (tagsTotalChars > MAX_YOUTUBE_TAGS_TOTAL_CHARS) {
    errors.push(
      `Search tags exceed YouTube's ${MAX_YOUTUBE_TAGS_TOTAL_CHARS}-character combined limit.`
    );
  }

  const rawCategoryId = String(input.categoryId || '27').trim();
  const categoryId = /^\d+$/.test(rawCategoryId) ? rawCategoryId : '27';

  const publishMode =
    input.publishMode === 'schedule'
      ? 'schedule'
      : input.publishMode === 'draft'
        ? 'draft'
        : 'now';

  let privacyStatus = String(input.privacyStatus || 'private').trim().toLowerCase();
  if (!PRIVACY_VALUES.includes(privacyStatus)) {
    errors.push('Choose Private, Unlisted, or Public visibility.');
    privacyStatus = 'private';
  }

  const madeForKids = Boolean(input.madeForKids);
  const thumbnailAssetId = input.thumbnailAssetId
    ? String(input.thumbnailAssetId).trim()
    : null;
  const playlistId = input.playlistId ? String(input.playlistId).trim() : null;

  let scheduledPublishAt = null;
  let scheduledTimezone = String(input.scheduledTimezone || 'UTC').trim() || 'UTC';

  if (publishMode === 'schedule' || input.scheduledPublishAt) {
    if (!isValidTimeZone(scheduledTimezone)) {
      errors.push('Select a valid timezone for scheduled publishing.');
    }

    let isoCandidate = null;
    if (input.scheduledPublishAt) {
      const parsed = new Date(input.scheduledPublishAt);
      if (!Number.isNaN(parsed.getTime())) {
        isoCandidate = parsed.toISOString();
      }
    } else if (input.scheduleDate && input.scheduleTime) {
      isoCandidate = zonedDateTimeToUtcIso(
        input.scheduleDate,
        input.scheduleTime,
        scheduledTimezone
      );
    }

    if (!isoCandidate) {
      errors.push('Enter a valid future date, time, and timezone to schedule publishing.');
    } else {
      const targetMs = new Date(isoCandidate).getTime();
      if (targetMs <= now.getTime() + MIN_SCHEDULE_LEAD_MS) {
        errors.push('Scheduled date and time must be in the future.');
      } else {
        scheduledPublishAt = isoCandidate;
      }
    }

    // YouTube requires privacyStatus='private' when publishAt is set
    if (publishMode === 'schedule' && privacyStatus !== 'private') {
      errors.push(
        'YouTube requires scheduled videos to stay Private until the scheduled publish time.'
      );
    }
  } else {
    scheduledTimezone = null;
  }

  if (errors.length > 0) {
    return { valid: false, errors, value: null };
  }

  return {
    valid: true,
    errors: [],
    value: {
      projectId,
      publishMode,
      title,
      description: finalDescription,
      rawDescription: String(input.description || '').trim(),
      hashtags,
      tags,
      categoryId,
      privacyStatus,
      madeForKids,
      thumbnailAssetId,
      playlistId,
      scheduledPublishAt,
      scheduledTimezone,
    },
  };
}
