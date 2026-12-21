/**
 * Server & shared validation rules for YouTube custom thumbnails.
 * Enforces official YouTube thumbnails.set limits (JPG/PNG, 4 B .. 50 MiB)
 * and extracts dimensions directly from PNG/JPEG headers in pure JS.
 */

export const MAX_THUMBNAIL_BYTES = 50 * 1024 * 1024; // 50 MiB
export const MIN_THUMBNAIL_BYTES = 4;

/**
 * Inspects image magic bytes strictly for JPEG and PNG (YouTube thumbnails.set formats).
 * @param {Uint8Array | Buffer} bytes
 * @returns {{ valid: boolean, mimeType: 'image/jpeg' | 'image/png' | null, error?: string }}
 */
export function validateImageMagicBytes(bytes) {
  if (!bytes || bytes.length < 8) {
    return {
      valid: false,
      mimeType: null,
      error: 'The selected image file is empty or incomplete.',
    };
  }

  // PNG signature: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return { valid: true, mimeType: 'image/png' };
  }

  // JPEG signature: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { valid: true, mimeType: 'image/jpeg' };
  }

  return {
    valid: false,
    mimeType: null,
    error: 'Please upload a valid JPG or PNG image file.',
  };
}

/**
 * Extracts width and height directly from PNG IHDR or JPEG SOF markers.
 * @param {Uint8Array | Buffer} bytes
 * @param {'image/jpeg' | 'image/png'} mimeType
 * @returns {{ width: number | null, height: number | null }}
 */
export function extractImageDimensions(bytes, mimeType) {
  if (!bytes || bytes.length < 24) {
    return { width: null, height: null };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (mimeType === 'image/png') {
    const ihdr = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
    if (ihdr === 'IHDR') {
      const width = view.getUint32(16, false);
      const height = view.getUint32(20, false);
      return width > 0 && height > 0 ? { width, height } : { width: null, height: null };
    }
    return { width: null, height: null };
  }

  if (mimeType === 'image/jpeg') {
    let offset = 2;
    while (offset + 8 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = bytes[offset + 1];
      if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
      if (marker === 0x00 || (marker >= 0xd0 && marker <= 0xd8)) {
        offset += 2;
        continue;
      }
      const segmentLen = view.getUint16(offset + 2, false);
      if (segmentLen < 2 || offset + 2 + segmentLen > bytes.length) break;

      // SOF0..SOF3, SOF5..SOF7, SOF9..SOF11, SOF13..SOF15
      const isSof =
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf);

      if (isSof && offset + 9 < bytes.length) {
        const height = view.getUint16(offset + 5, false);
        const width = view.getUint16(offset + 7, false);
        return width > 0 && height > 0 ? { width, height } : { width: null, height: null };
      }

      offset += 2 + segmentLen;
    }
  }

  return { width: null, height: null };
}

/**
 * Validates thumbnail file size, format, and aspect-ratio suitability for YouTube.
 * @param {{ fileSizeBytes: number, mimeType: string, width?: number | null, height?: number | null, videoFormat?: 'shorts' | 'standard' | 'square' }} input
 */
export function validateThumbnailSpec({
  fileSizeBytes,
  mimeType,
  width = null,
  height = null,
  videoFormat = 'shorts',
}) {
  const errors = [];
  const warnings = [];

  if (mimeType !== 'image/jpeg' && mimeType !== 'image/png') {
    errors.push('Thumbnails must be JPG or PNG images.');
  }

  if (
    typeof fileSizeBytes !== 'number' ||
    !Number.isFinite(fileSizeBytes) ||
    fileSizeBytes < MIN_THUMBNAIL_BYTES
  ) {
    errors.push('The thumbnail file is empty or too small.');
  } else if (fileSizeBytes > MAX_THUMBNAIL_BYTES) {
    errors.push('Thumbnail exceeds the 50 MB YouTube limit.');
  }

  if (width && height) {
    if (videoFormat === 'shorts') {
      if (width > height) {
        warnings.push('This image is landscape; a vertical 9:16 thumbnail (e.g., 1080 × 1920) fits Shorts best.');
      } else if (width < 720) {
        warnings.push('For crisp Shorts thumbnails, aim for at least 1080 × 1920 resolution.');
      }
    } else if (videoFormat === 'standard') {
      if (height > width) {
        warnings.push('This image is vertical; a 16:9 widescreen thumbnail (e.g., 1280 × 720) fits standard videos best.');
      } else if (width < 640) {
        warnings.push('YouTube recommends thumbnails at least 1280 × 720 pixels (minimum 640 px wide).');
      }
    }
  } else {
    warnings.push('Image dimensions could not be read from the file header.');
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
  };
}
