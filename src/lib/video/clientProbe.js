import { classifyVideoFormat, validateMp4HeaderBytes } from '@/lib/validation/videoRules';

const FULL_HASH_LIMIT_BYTES = 150 * 1024 * 1024; // 150 MB

export function formatFileSize(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function formatDuration(seconds) {
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  const total = Math.round(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatBitrate(bps) {
  if (typeof bps !== 'number' || !Number.isFinite(bps) || bps <= 0) return null;
  const mbps = bps / 1_000_000;
  return mbps >= 1 ? `${mbps.toFixed(1)} Mbps` : `${Math.round(bps / 1000)} kbps`;
}

/**
 * Reads the initial 64 bytes of a File and verifies ISO-BMFF `ftyp` MP4 signature.
 * @param {File} file
 */
export async function readAndValidateMp4Header(file) {
  const slice = file.slice(0, 64);
  const buffer = await slice.arrayBuffer();
  return {
    bytes: new Uint8Array(buffer),
    check: validateMp4HeaderBytes(new Uint8Array(buffer)),
  };
}

/**
 * Computes a deterministic SHA-256 fingerprint for duplicate import detection.
 * @param {File} file
 */
export async function computeFileFingerprint(file) {
  if (typeof crypto === 'undefined' || !crypto.subtle) {
    return null;
  }

  let dataBuffer;
  let prefix = '';

  if (file.size <= FULL_HASH_LIMIT_BYTES) {
    dataBuffer = await file.arrayBuffer();
  } else {
    prefix = 'sampled-';
    const chunk = 2 * 1024 * 1024;
    const head = await file.slice(0, chunk).arrayBuffer();
    const midStart = Math.max(0, Math.floor(file.size / 2 - chunk / 2));
    const mid = await file.slice(midStart, midStart + chunk).arrayBuffer();
    const tail = await file.slice(Math.max(0, file.size - chunk)).arrayBuffer();
    const sizeBytes = new TextEncoder().encode(`size:${file.size}:`);
    const combined = new Uint8Array(
      sizeBytes.byteLength + head.byteLength + mid.byteLength + tail.byteLength
    );
    combined.set(sizeBytes, 0);
    combined.set(new Uint8Array(head), sizeBytes.byteLength);
    combined.set(new Uint8Array(mid), sizeBytes.byteLength + head.byteLength);
    combined.set(
      new Uint8Array(tail),
      sizeBytes.byteLength + head.byteLength + mid.byteLength
    );
    dataBuffer = combined.buffer;
  }

  const digest = await crypto.subtle.digest('SHA-256', dataBuffer);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return `${prefix}${hex}`;
}

/**
 * Loads the video in an off-DOM HTML5 video element to verify playability and read dimensions & duration.
 * @param {string} objectUrl
 */
export function probeVideoInBrowser(objectUrl) {
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.preload = 'metadata';

    const cleanup = () => {
      video.removeAttribute('src');
      video.load();
    };

    const timeoutId = setTimeout(() => {
      cleanup();
      resolve({
        playable: false,
        width: null,
        height: null,
        durationSeconds: null,
        aspectRatio: null,
        videoFormat: 'shorts',
        notes: [],
      });
    }, 10000);

    video.onloadedmetadata = () => {
      clearTimeout(timeoutId);
      const width = video.videoWidth || null;
      const height = video.videoHeight || null;
      const durationSeconds = Number.isFinite(video.duration)
        ? Math.round(video.duration * 1000) / 1000
        : null;

      const classification = classifyVideoFormat({
        width,
        height,
        durationSeconds,
      });

      cleanup();
      resolve({
        playable: Boolean(width && height),
        width,
        height,
        durationSeconds,
        aspectRatio: classification.aspectRatio,
        videoFormat: classification.videoFormat,
        notes: classification.notes,
      });
    };

    video.onerror = () => {
      clearTimeout(timeoutId);
      cleanup();
      resolve({
        playable: false,
        width: null,
        height: null,
        durationSeconds: null,
        aspectRatio: null,
        videoFormat: 'shorts',
        notes: [],
      });
    };

    video.src = objectUrl;
  });
}

/**
 * Submits multipart FormData with real upload progress callbacks.
 */
export function submitFormWithProgress(url, method, formData, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && typeof onProgress === 'function') {
        const pct = Math.round((event.loaded / event.total) * 100);
        onProgress(pct);
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText);
        resolve({ status: xhr.status, payload: parsed });
      } catch {
        reject(new Error('Could not read server response.'));
      }
    };

    xhr.onerror = () => {
      reject(new Error('Connection interrupted during upload.'));
    };

    xhr.send(formData);
  });
}

export function inspectVideoOnServer(formData, onProgress) {
  return submitFormWithProgress('/api/videos/inspect', 'POST', formData, onProgress);
}
