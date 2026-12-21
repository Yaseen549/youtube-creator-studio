import { afterEach, describe, expect, it } from 'vitest';
import {
  classifyVideoFormat,
  validateMp4HeaderBytes,
  validateVideoFileMeta,
} from '@/lib/validation/videoRules';
import { parseScriptFileContent } from '@/lib/validation/scriptRules';
import {
  inspectBufferWithFfprobe,
  parseFfprobeOutput,
  parseRationalFrameRate,
} from '@/services/video/ffprobeService';

const ORIGINAL_ENV = { ...process.env };

afterEach(() => {
  process.env = { ...ORIGINAL_ENV };
});

function makeFakeMp4Header(brand = 'isom') {
  const buf = Buffer.alloc(32);
  buf.writeUInt32BE(24, 0);
  buf.write('ftyp', 4, 'ascii');
  buf.write(brand, 8, 'ascii');
  return buf;
}

describe('MP4 validation & format classification', () => {
  it('accepts valid ISO-BMFF ftyp MP4 headers and rejects disguised files', () => {
    expect(validateMp4HeaderBytes(makeFakeMp4Header('isom'))).toEqual({
      valid: true,
      brand: 'isom',
    });

    const pngHeader = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 1]);
    expect(validateMp4HeaderBytes(pngHeader).valid).toBe(false);
    expect(validateMp4HeaderBytes(Buffer.from('short')).valid).toBe(false);
  });

  it('validates file extension, MIME type, and MAX_VIDEO_SIZE_MB limit', () => {
    expect(
      validateVideoFileMeta({
        filename: 'short.mp4',
        mimeType: 'video/mp4',
        sizeBytes: 1024 * 1024,
        maxVideoSizeMb: 512,
      }).valid
    ).toBe(true);

    const tooLarge = validateVideoFileMeta({
      filename: 'huge.mp4',
      mimeType: 'video/mp4',
      sizeBytes: 600 * 1024 * 1024,
      maxVideoSizeMb: 512,
    });
    expect(tooLarge.valid).toBe(false);
    expect(tooLarge.errors[0]).toContain('512 MB');

    const badExt = validateVideoFileMeta({
      filename: 'clip.mov',
      mimeType: 'video/quicktime',
      sizeBytes: 1024,
    });
    expect(badExt.valid).toBe(false);
  });

  it('classifies Shorts (9:16), standard (16:9), and long vertical videos accurately', () => {
    const shortRes = classifyVideoFormat({
      width: 1080,
      height: 1920,
      durationSeconds: 45,
    });
    expect(shortRes.aspectRatio).toBe('9:16');
    expect(shortRes.videoFormat).toBe('shorts');
    expect(shortRes.shortsEligible).toBe(true);

    const longVertical = classifyVideoFormat({
      width: 1080,
      height: 1920,
      durationSeconds: 210,
    });
    expect(longVertical.videoFormat).toBe('standard');
    expect(longVertical.shortsEligible).toBe(false);

    const widescreen = classifyVideoFormat({
      width: 1920,
      height: 1080,
      durationSeconds: 120,
    });
    expect(widescreen.aspectRatio).toBe('16:9');
    expect(widescreen.videoFormat).toBe('standard');
  });
});

describe('FFprobe parsing & graceful missing-binary handling', () => {
  it('parses rational frame rates safely', () => {
    expect(parseRationalFrameRate('30/1')).toBe(30);
    expect(parseRationalFrameRate('30000/1001')).toBe(29.97);
    expect(parseRationalFrameRate('0/0')).toBeNull();
  });

  it('extracts duration, resolution, FPS, codecs, and bitrate from FFprobe JSON', () => {
    const parsed = parseFfprobeOutput({
      format: {
        format_name: 'mov,mp4,m4a,3gp,3g2,mj2',
        duration: '58.420',
        bit_rate: '4200000',
      },
      streams: [
        {
          codec_type: 'video',
          codec_name: 'h264',
          width: 1080,
          height: 1920,
          avg_frame_rate: '30/1',
          pix_fmt: 'yuv420p',
        },
        {
          codec_type: 'audio',
          codec_name: 'aac',
        },
      ],
    });

    expect(parsed.valid).toBe(true);
    expect(parsed.metadata).toMatchObject({
      width: 1080,
      height: 1920,
      fps: 30,
      aspectRatio: '9:16',
      videoFormat: 'shorts',
      videoCodec: 'h264',
      audioCodec: 'aac',
      bitrateBps: 4200000,
    });
  });

  it('handles missing FFprobe installation gracefully without fabricating metadata', async () => {
    process.env.FFPROBE_PATH = '/nonexistent-dir/missing-ffprobe-binary';
    const result = await inspectBufferWithFfprobe(makeFakeMp4Header('isom'));
    expect(result.available).toBe(false);
    expect(result.extracted).toBe(false);
    expect(result.reason).toBe('FFPROBE_NOT_FOUND');
    expect(result.metadata).toBeNull();
  });
});

describe('Script file parsing (.txt, .srt, .json)', () => {
  it('strips SRT timestamps cleanly and parses JSON scripts', () => {
    const srt = '1\n00:00:00,000 --> 00:00:02,500\nHello science fans.\n\n2\n00:00:02,600 --> 00:00:05,000\nWelcome back.';
    const srtParsed = parseScriptFileContent('captions.srt', srt);
    expect(srtParsed.valid).toBe(true);
    expect(srtParsed.text).toBe('Hello science fans.\nWelcome back.');

    const jsonParsed = parseScriptFileContent(
      'project.json',
      JSON.stringify({ script: 'Quantum tunneling explained in 60 seconds.' })
    );
    expect(jsonParsed.valid).toBe(true);
    expect(jsonParsed.text).toContain('Quantum tunneling');

    expect(parseScriptFileContent('notes.exe', 'bad').valid).toBe(false);
  });
});
