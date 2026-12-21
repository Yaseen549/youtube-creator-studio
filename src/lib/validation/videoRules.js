/**
 * Server & shared video validation rules for MP4 imports.
 * Enforces extension, MIME, size limits, and ISO-BMFF `ftyp` header integrity.
 */

const ALLOWED_MP4_BRANDS = new Set([
  'isom',
  'iso2',
  'iso3',
  'iso4',
  'iso5',
  'iso6',
  'mp41',
  'mp42',
  'avc1',
  'M4V ',
  'M4A ',
  'mmp4',
  'dash',
]);

/**
 * Validates the first bytes of an MP4 container for the ISO-BMFF `ftyp` box.
 * Prevents renamed non-video files (e.g. .txt or .jpg renamed to .mp4).
 * @param {Uint8Array | Buffer} bytes
 * @returns {{ valid: boolean, brand: string | null, reason?: string }}
 */
export function validateMp4HeaderBytes(bytes) {
  if (!bytes || bytes.length < 12) {
    return {
      valid: false,
      brand: null,
      reason: 'The file is too small or incomplete to be a valid MP4 video.',
    };
  }

  const boxType = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]);
  if (boxType !== 'ftyp') {
    return {
      valid: false,
      brand: null,
      reason: 'This file does not appear to be a valid MP4 video container.',
    };
  }

  const brand = String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]);
  if (!ALLOWED_MP4_BRANDS.has(brand) && !/^[A-Za-z0-9 ]{4}$/.test(brand)) {
    return {
      valid: false,
      brand,
      reason: 'Unsupported MP4 container format.',
    };
  }

  return { valid: true, brand };
}

/**
 * Validates basic MP4 file metadata (filename, MIME type, and size limit).
 * @param {{ filename: string, mimeType?: string, sizeBytes: number, maxVideoSizeMb?: number }} input
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateVideoFileMeta({
  filename,
  mimeType = '',
  sizeBytes,
  maxVideoSizeMb = 512,
}) {
  const errors = [];
  const lowerName = (filename || '').trim().toLowerCase();

  if (!lowerName || !lowerName.endsWith('.mp4')) {
    errors.push('Please select an MP4 (.mp4) video file.');
  }

  const normalizedMime = (mimeType || '').trim().toLowerCase();
  if (normalizedMime && normalizedMime !== 'video/mp4' && normalizedMime !== 'application/mp4') {
    errors.push('Unsupported file type. Only MP4 video files are supported.');
  }

  if (typeof sizeBytes !== 'number' || !Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    errors.push('The selected video file is empty or unreadable.');
  } else {
    const maxBytes = maxVideoSizeMb * 1024 * 1024;
    if (sizeBytes > maxBytes) {
      errors.push(`Video exceeds the configured ${maxVideoSizeMb} MB limit.`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

function gcd(a, b) {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y !== 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return x || 1;
}

/**
 * Computes aspect ratio string (e.g., "9:16", "16:9") and classifies video format.
 * @param {{ width?: number | null, height?: number | null, durationSeconds?: number | null }} dims
 */
export function classifyVideoFormat({ width, height, durationSeconds }) {
  if (!width || !height || width <= 0 || height <= 0) {
    return {
      aspectRatio: null,
      videoFormat: 'shorts',
      shortsEligible: null,
      notes: [],
    };
  }

  const divisor = gcd(width, height);
  const ratioW = Math.round(width / divisor);
  const ratioH = Math.round(height / divisor);
  const aspectRatio = `${ratioW}:${ratioH}`;

  const isVertical = height > width;
  const isSquare = height === width;
  const durationOkForShorts =
    typeof durationSeconds === 'number' ? durationSeconds <= 180 : true;

  let videoFormat = 'standard';
  if (isVertical && durationOkForShorts) {
    videoFormat = 'shorts';
  } else if (isSquare) {
    videoFormat = durationOkForShorts ? 'shorts' : 'square';
  }

  const notes = [];
  if (isVertical && typeof durationSeconds === 'number' && durationSeconds > 180) {
    notes.push('Vertical video is over 3 minutes, so YouTube treats it as a standard video rather than a Short.');
  }
  if (width === 1080 && height === 1920) {
    notes.push('Matches recommended 1080 × 1920 Shorts resolution.');
  }

  return {
    aspectRatio,
    videoFormat,
    shortsEligible: (isVertical || isSquare) && durationOkForShorts,
    notes,
  };
}
