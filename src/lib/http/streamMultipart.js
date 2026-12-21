import { PassThrough } from 'node:stream';

export class MultipartParseError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.name = 'MultipartParseError';
    this.code = code;
    this.status = status;
  }
}

function extractBoundary(contentType = '') {
  const match = String(contentType).match(/boundary=(?:"([^"]+)"|([^;\s]+))/i);
  return match ? match[1] || match[2] : null;
}

function parseContentDisposition(headerValue = '') {
  const nameMatch = headerValue.match(/\bname="([^"]+)"/i);
  const filenameMatch = headerValue.match(/\bfilename="([^"]*)"/i);
  return {
    name: nameMatch ? nameMatch[1] : null,
    filename: filenameMatch ? filenameMatch[1] : null,
  };
}

function parsePartHeaders(headerBlock) {
  const lines = headerBlock.split('\r\n');
  const headers = {};
  for (const line of lines) {
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = line.slice(idx + 1).trim();
    headers[key] = val;
  }
  const disp = parseContentDisposition(headers['content-disposition'] || '');
  return {
    name: disp.name,
    filename: disp.filename,
    contentType: headers['content-type'] || '',
  };
}

/**
 * Streams a `multipart/form-data` Web Request body without buffering large video files in memory.
 * Text fields and small files are collected cleanly; designated `streamFileFields` are piped
 * directly through a Node `PassThrough` stream to the provided `onFilePart` handler.
 */
export async function parseStreamingMultipart(
  request,
  {
    streamFileFields = ['video'],
    maxTextFieldBytes = 256 * 1024,
    maxSmallFileBytes = 50 * 1024 * 1024,
    onFilePart,
  } = {}
) {
  const contentType = request.headers.get('content-type') || '';
  const boundary = extractBoundary(contentType);
  if (!boundary) {
    throw new MultipartParseError(
      'INVALID_CONTENT_TYPE',
      'Missing multipart upload boundary.',
      400
    );
  }

  if (!request.body) {
    throw new MultipartParseError(
      'EMPTY_BODY',
      'No upload data was received by the server.',
      400
    );
  }

  const streamSet = new Set(streamFileFields);
  const fields = {};
  const files = {};
  const streamedResults = {};

  const boundaryMarker = Buffer.from(`--${boundary}`, 'latin1');
  const crlfBoundary = Buffer.from(`\r\n--${boundary}`, 'latin1');
  const headerSep = Buffer.from('\r\n\r\n', 'latin1');

  const reader = request.body.getReader();
  let buffer = Buffer.alloc(0);
  let state = 'preamble'; // 'preamble' | 'headers' | 'body' | 'done'
  let currentPart = null;
  let currentTextChunks = [];
  let currentTextLen = 0;
  let activeStream = null;
  let activeStreamPromise = null;

  function startPart(meta) {
    currentPart = meta;
    if (meta.filename !== null && streamSet.has(meta.name) && onFilePart) {
      const passThrough = new PassThrough();
      activeStream = passThrough;
      activeStreamPromise = Promise.resolve(
        onFilePart({
          name: meta.name,
          filename: meta.filename,
          mimeType: meta.contentType,
          stream: passThrough,
        })
      ).then((res) => {
        streamedResults[meta.name] = res;
      });
    } else {
      currentTextChunks = [];
      currentTextLen = 0;
    }
  }

  async function writePartData(chunk) {
    if (!chunk || chunk.length === 0) return;
    if (activeStream) {
      if (!activeStream.write(chunk)) {
        await new Promise((resolve) => activeStream.once('drain', resolve));
      }
      return;
    }

    const limit =
      currentPart?.filename !== null ? maxSmallFileBytes : maxTextFieldBytes;
    currentTextLen += chunk.length;
    if (currentTextLen > limit) {
      throw new MultipartParseError(
        'FIELD_TOO_LARGE',
        currentPart?.filename !== null
          ? 'Attached file exceeds the allowed size.'
          : 'Form metadata exceeds the allowed size.',
        413
      );
    }
    currentTextChunks.push(chunk);
  }

  async function finishPart() {
    if (activeStream) {
      const streamRef = activeStream;
      const promiseRef = activeStreamPromise;
      activeStream = null;
      activeStreamPromise = null;
      streamRef.end();
      await promiseRef;
    } else if (currentPart?.name) {
      const combined = Buffer.concat(currentTextChunks);
      if (currentPart.filename !== null) {
        files[currentPart.name] = {
          filename: currentPart.filename,
          mimeType: currentPart.contentType,
          buffer: combined,
          size: combined.length,
        };
      } else {
        fields[currentPart.name] = combined.toString('utf8');
      }
    }
    currentPart = null;
    currentTextChunks = [];
    currentTextLen = 0;
  }

  try {
    while (state !== 'done') {
      const { value, done } = await reader.read();
      if (value && value.length > 0) {
        const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
        buffer = buffer.length === 0 ? chunk : Buffer.concat([buffer, chunk]);
      }

      let progressed = true;
      while (progressed && state !== 'done') {
        progressed = false;

        if (state === 'preamble') {
          const idx = buffer.indexOf(boundaryMarker);
          if (idx === -1) {
            if (buffer.length > boundaryMarker.length) {
              buffer = buffer.subarray(buffer.length - boundaryMarker.length);
            }
          } else {
            const after = buffer.subarray(idx + boundaryMarker.length);
            if (after.length >= 2) {
              if (after[0] === 0x2d && after[1] === 0x2d) {
                state = 'done';
                buffer = Buffer.alloc(0);
              } else if (after[0] === 0x0d && after[1] === 0x0a) {
                buffer = after.subarray(2);
                state = 'headers';
                progressed = true;
              }
            }
          }
        } else if (state === 'headers') {
          const sepIdx = buffer.indexOf(headerSep);
          if (sepIdx !== -1) {
            const headerStr = buffer.subarray(0, sepIdx).toString('utf8');
            buffer = buffer.subarray(sepIdx + headerSep.length);
            startPart(parsePartHeaders(headerStr));
            state = 'body';
            progressed = true;
          } else if (buffer.length > 32 * 1024) {
            throw new MultipartParseError(
              'MALFORMED_HEADERS',
              'Upload headers were too large or malformed.',
              400
            );
          }
        } else if (state === 'body') {
          const bIdx = buffer.indexOf(crlfBoundary);
          if (bIdx === -1) {
            // Keep tail of length crlfBoundary.length + 2 so split boundaries across chunks are never missed
            const safeFlushLen = buffer.length - (crlfBoundary.length + 4);
            if (safeFlushLen > 0) {
              await writePartData(buffer.subarray(0, safeFlushLen));
              buffer = buffer.subarray(safeFlushLen);
            }
          } else {
            await writePartData(buffer.subarray(0, bIdx));
            const afterBoundary = buffer.subarray(bIdx + crlfBoundary.length);
            if (afterBoundary.length >= 2) {
              await finishPart();
              if (afterBoundary[0] === 0x2d && afterBoundary[1] === 0x2d) {
                state = 'done';
                buffer = Buffer.alloc(0);
              } else if (afterBoundary[0] === 0x0d && afterBoundary[1] === 0x0a) {
                buffer = afterBoundary.subarray(2);
                state = 'headers';
                progressed = true;
              } else {
                // Boundary matched prefix only; wait for more bytes
                buffer = buffer.subarray(bIdx);
              }
            }
          }
        }
      }

      if (done) {
        if (state !== 'done') {
          throw new MultipartParseError(
            'TRUNCATED_UPLOAD',
            'The video upload ended unexpectedly before finishing. Check file size limits and try again.',
            400
          );
        }
        break;
      }
    }
  } catch (err) {
    if (activeStream) {
      activeStream.destroy(err);
      await activeStreamPromise?.catch(() => {});
      activeStream = null;
    }
    throw err;
  } finally {
    reader.releaseLock();
  }

  return { fields, files, streamedResults };
}
