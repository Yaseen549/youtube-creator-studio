import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { getServerEnv } from '@/lib/env';
import { classifyVideoFormat } from '@/lib/validation/videoRules';

const execFileAsync = promisify(execFile);
const FFPROBE_TIMEOUT_MS = 15_000;

/**
 * Safely parses rational frame rate strings like "30/1" or "30000/1001" without eval.
 * @param {string | undefined | null} rateStr
 * @returns {number | null}
 */
export function parseRationalFrameRate(rateStr) {
  if (!rateStr || typeof rateStr !== 'string') return null;
  const trimmed = rateStr.trim();
  if (!trimmed || trimmed === '0/0') return null;

  if (trimmed.includes('/')) {
    const [numStr, denStr] = trimmed.split('/');
    const num = Number(numStr);
    const den = Number(denStr);
    if (!Number.isFinite(num) || !Number.isFinite(den) || den <= 0 || num <= 0) {
      return null;
    }
    return Math.round((num / den) * 100) / 100;
  }

  const parsed = Number(trimmed);
  return Number.isFinite(parsed) && parsed > 0
    ? Math.round(parsed * 100) / 100
    : null;
}

/**
 * Parses raw JSON output from `ffprobe -v quiet -print_format json -show_format -show_streams`.
 * @param {object} probeJson
 */
export function parseFfprobeOutput(probeJson) {
  const streams = Array.isArray(probeJson?.streams) ? probeJson.streams : [];
  const format = probeJson?.format || {};

  const videoStream = streams.find((s) => s.codec_type === 'video') || null;
  const audioStream = streams.find((s) => s.codec_type === 'audio') || null;

  if (!videoStream) {
    return {
      valid: false,
      error: 'No video stream was found inside this MP4 file.',
      metadata: null,
    };
  }

  const width = Number.isFinite(Number(videoStream.width)) ? Number(videoStream.width) : null;
  const height = Number.isFinite(Number(videoStream.height)) ? Number(videoStream.height) : null;

  const rawDuration = videoStream.duration ?? format.duration;
  const durationSeconds =
    rawDuration !== undefined && Number.isFinite(Number(rawDuration))
      ? Math.round(Number(rawDuration) * 1000) / 1000
      : null;

  const fps =
    parseRationalFrameRate(videoStream.avg_frame_rate) ||
    parseRationalFrameRate(videoStream.r_frame_rate);

  const rawBitrate = format.bit_rate ?? videoStream.bit_rate;
  const bitrateBps =
    rawBitrate !== undefined && Number.isFinite(Number(rawBitrate)) && Number(rawBitrate) > 0
      ? Math.round(Number(rawBitrate))
      : null;

  const formatInfo = classifyVideoFormat({ width, height, durationSeconds });

  return {
    valid: true,
    metadata: {
      durationSeconds,
      width,
      height,
      fps,
      aspectRatio: formatInfo.aspectRatio,
      videoFormat: formatInfo.videoFormat,
      shortsEligible: formatInfo.shortsEligible,
      notes: formatInfo.notes,
      videoCodec: videoStream.codec_name || null,
      audioCodec: audioStream?.codec_name || null,
      bitrateBps,
      formatName: format.format_name || null,
      pixelFormat: videoStream.pix_fmt || null,
      hasAudio: Boolean(audioStream),
    },
  };
}

function resolveFfprobeCommand() {
  const configured = getServerEnv().FFPROBE_PATH.trim();
  return configured || 'ffprobe';
}

/**
 * Checks whether FFprobe is available on the server host without crashing.
 */
export async function checkFfprobeAvailability() {
  const cmd = resolveFfprobeCommand();
  try {
    await execFileAsync(cmd, ['-version'], { timeout: 4000 });
    return { available: true, command: cmd };
  } catch (error) {
    return {
      available: false,
      command: cmd,
      reason: error?.code === 'ENOENT' ? 'FFPROBE_NOT_FOUND' : 'FFPROBE_UNAVAILABLE',
    };
  }
}

/**
 * Runs FFprobe directly on an existing disk file path.
 * Never fabricates metadata when FFprobe is missing or fails.
 * @param {string} filePath
 */
export async function inspectFilePathWithFfprobe(filePath) {
  const cmd = resolveFfprobeCommand();

  try {
    const { stdout } = await execFileAsync(
      cmd,
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath],
      { timeout: FFPROBE_TIMEOUT_MS, maxBuffer: 2 * 1024 * 1024 }
    );

    const parsedJson = JSON.parse(stdout);
    const parsed = parseFfprobeOutput(parsedJson);

    return {
      available: true,
      extracted: parsed.valid,
      error: parsed.valid ? null : parsed.error,
      metadata: parsed.metadata,
    };
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return {
        available: false,
        extracted: false,
        reason: 'FFPROBE_NOT_FOUND',
        error: 'Deep video inspection tool is not installed on this server.',
        metadata: null,
      };
    }

    return {
      available: true,
      extracted: false,
      reason: 'FFPROBE_FAILED',
      error: 'Could not extract detailed properties from this video file.',
      metadata: null,
    };
  }
}

/**
 * Runs FFprobe against a buffer using a temporary file cleaned up in `finally`.
 * @param {Buffer} fileBuffer
 */
export async function inspectBufferWithFfprobe(fileBuffer) {
  const tempPath = path.join(os.tmpdir(), `cs-probe-${crypto.randomUUID()}.mp4`);
  try {
    await fs.writeFile(tempPath, fileBuffer);
    return await inspectFilePathWithFfprobe(tempPath);
  } finally {
    await fs.unlink(tempPath).catch(() => {});
  }
}
