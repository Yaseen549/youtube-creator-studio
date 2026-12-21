import { createPartFromUri, GoogleGenAI } from '@google/genai';
import { getServerEnv, validateCapabilityEnv } from '@/lib/env';
import { logSafeDiagnostic, redactSensitiveText } from '@/services/security/redact';
import {
  buildAnalysisPrompt,
  buildDirectVideoAnalysisPrompt,
  buildMetadataPrompt,
  buildRegenerateFieldPrompt,
  DIRECT_VIDEO_SYSTEM_INSTRUCTION,
  SYSTEM_INSTRUCTION,
} from '@/services/ai/prompts';
import {
  CONTENT_ANALYSIS_GEMINI_SCHEMA,
  contentAnalysisSchema,
  DIRECT_VIDEO_METADATA_GEMINI_SCHEMA,
  directVideoMetadataSchema,
  METADATA_PACKAGE_GEMINI_SCHEMA,
  metadataPackageSchema,
  normalizeDirectVideoMetadata,
  normalizeMetadataPackage,
  SINGLE_FIELD_GEMINI_SCHEMAS,
  SINGLE_FIELD_ZOD_SCHEMAS,
} from '@/services/ai/schemas';

export class AiNotConfiguredError extends Error {
  constructor(message) {
    super(message || 'AI setup required before generating video details.');
    this.name = 'AiNotConfiguredError';
    this.code = 'AI_NOT_CONFIGURED';
  }
}

export class AiResponseValidationError extends Error {
  constructor(message) {
    super(message || 'AI assistant returned an unexpected format. Please try again.');
    this.name = 'AiResponseValidationError';
    this.code = 'AI_INVALID_RESPONSE';
  }
}

export class AiProviderError extends Error {
  constructor(code, message, status = 502) {
    super(message);
    this.name = 'AiProviderError';
    this.code = code;
    this.status = status;
  }
}

function createGeminiClient(rawEnv = process.env) {
  const check = validateCapabilityEnv('ai', rawEnv);
  if (!check.valid) {
    throw new AiNotConfiguredError(
      'AI setup required. Add your AI API key on the server to generate video details.'
    );
  }
  const env = getServerEnv(rawEnv);
  return {
    client: new GoogleGenAI({ apiKey: env.GEMINI_API_KEY }),
    model: env.GEMINI_MODEL,
  };
}

export const GEMINI_FALLBACK_MODELS = [
  'gemini-2.5-flash',
  'gemini-2.5-flash-lite',
  'gemini-2.5-pro',
  'gemini-2.0-flash',
];

export function getCandidateGeminiModels(primaryModel) {
  const seen = new Set();
  const list = [];
  for (const candidate of [primaryModel, ...GEMINI_FALLBACK_MODELS]) {
    const clean = String(candidate || '').trim();
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    list.push(clean);
  }
  return list;
}

function isAuthError(status, safeMsg) {
  return (
    status === 401 ||
    status === 403 ||
    /api key|permission_denied|unauthenticated/i.test(safeMsg)
  );
}

function shouldRotateGeminiModel(status, safeMsg) {
  if (isAuthError(status, safeMsg)) return false;
  return (
    status === 404 ||
    status === 429 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504 ||
    /not found|not supported|deprecated|unavailable|overloaded|quota|rate|resource_exhausted|model/i.test(
      safeMsg
    )
  );
}

function mapGeminiRequestError(error, defaultCode, defaultMessage) {
  const safeMsg = redactSensitiveText(error?.message || '');
  const status = Number(error?.status || error?.statusCode || 502);
  if (status === 429 || /quota|rate|resource_exhausted/i.test(safeMsg)) {
    return new AiProviderError(
      'AI_RATE_LIMITED',
      'AI assistant rate limit reached across available models. Please wait a moment and try again.',
      429
    );
  }
  if (isAuthError(status, safeMsg)) {
    return new AiProviderError(
      'AI_AUTH_FAILED',
      'AI credentials could not be verified. Check your server AI key configuration.',
      502
    );
  }
  return new AiProviderError(defaultCode, defaultMessage, status >= 400 ? status : 502);
}

async function generateContentWithModelRotation({
  client,
  primaryModel,
  contents,
  config,
  defaultErrorCode = 'AI_REQUEST_FAILED',
  defaultErrorMessage = 'AI assistant could not complete the request.',
}) {
  const candidates = getCandidateGeminiModels(primaryModel);
  let lastError = null;

  for (let i = 0; i < candidates.length; i += 1) {
    const modelName = candidates[i];
    try {
      const response = await client.models.generateContent({
        model: modelName,
        contents,
        config,
      });
      return { response, modelUsed: modelName };
    } catch (error) {
      lastError = error;
      const safeMsg = redactSensitiveText(error?.message || '');
      const status = Number(error?.status || error?.statusCode || 502);
      const hasNext = i < candidates.length - 1;

      if (hasNext && shouldRotateGeminiModel(status, safeMsg)) {
        logSafeDiagnostic({
          route: 'geminiProvider',
          stage: 'gemini_model_rotation',
          category: 'MODEL_UNAVAILABLE',
          status,
          error: `Model "${modelName}" unavailable (${safeMsg || status}); rotating to "${candidates[i + 1]}".`,
        });
        continue;
      }

      throw mapGeminiRequestError(error, defaultErrorCode, defaultErrorMessage);
    }
  }

  throw mapGeminiRequestError(lastError, defaultErrorCode, defaultErrorMessage);
}

async function generateStructuredJson({
  client,
  model,
  prompt,
  responseSchema,
  zodSchema,
  temperature = 0.4,
}) {
  const { response } = await generateContentWithModelRotation({
    client,
    primaryModel: model,
    contents: prompt,
    config: {
      systemInstruction: SYSTEM_INSTRUCTION,
      responseMimeType: 'application/json',
      responseSchema,
      temperature,
    },
    defaultErrorCode: 'AI_REQUEST_FAILED',
    defaultErrorMessage:
      'AI assistant could not complete the request. Your edits were preserved.',
  });

  const rawText = typeof response?.text === 'string' ? response.text.trim() : '';
  if (!rawText) {
    throw new AiResponseValidationError('AI assistant returned an empty response.');
  }

  let parsedJson;
  try {
    parsedJson = JSON.parse(rawText);
  } catch {
    throw new AiResponseValidationError();
  }

  const validated = zodSchema.safeParse(parsedJson);
  if (!validated.success) {
    throw new AiResponseValidationError(
      'AI assistant returned incomplete details. Please retry or edit manually.'
    );
  }

  return validated.data;
}

export function createGeminiProvider(rawEnv = process.env) {
  return {
    id: 'gemini',
    get model() {
      return getServerEnv(rawEnv).GEMINI_MODEL;
    },

    async analyseVideoContext(contextInput) {
      const { client, model } = createGeminiClient(rawEnv);
      return generateStructuredJson({
        client,
        model,
        prompt: buildAnalysisPrompt(contextInput),
        responseSchema: CONTENT_ANALYSIS_GEMINI_SCHEMA,
        zodSchema: contentAnalysisSchema,
        temperature: 0.2,
      });
    },

    async generateCompleteMetadata(contextInput, analysis) {
      const { client, model } = createGeminiClient(rawEnv);
      const rawPackage = await generateStructuredJson({
        client,
        model,
        prompt: buildMetadataPrompt(contextInput, analysis),
        responseSchema: METADATA_PACKAGE_GEMINI_SCHEMA,
        zodSchema: metadataPackageSchema,
        temperature: 0.5,
      });
      return normalizeMetadataPackage(rawPackage, contextInput?.project?.video_format);
    },

    async regenerateField(contextInput, currentMetadata, fieldName) {
      const zodSchema = SINGLE_FIELD_ZOD_SCHEMAS[fieldName];
      const geminiSchema = SINGLE_FIELD_GEMINI_SCHEMAS[fieldName];
      if (!zodSchema || !geminiSchema) {
        throw new Error(`Unsupported metadata field for regeneration: ${fieldName}`);
      }

      const { client, model } = createGeminiClient(rawEnv);
      const result = await generateStructuredJson({
        client,
        model,
        prompt: buildRegenerateFieldPrompt(contextInput, currentMetadata, fieldName),
        responseSchema: geminiSchema,
        zodSchema,
        temperature: 0.65,
      });

      const normalized = normalizeMetadataPackage(
        {
          titleOptions: result.titleOptions || ['Placeholder'],
          shortDescription: result.shortDescription || 'Placeholder',
          longDescription: result.longDescription || 'Placeholder',
          hashtags: result.hashtags || ['#Shorts'],
          searchTags: result.searchTags || ['video'],
          suggestedCategory: result.suggestedCategory || { id: '27', name: 'Education' },
          suggestedPlaylistName: result.suggestedPlaylistName || '',
          thumbnailText: result.thumbnailText || '',
          thumbnailConcept: result.thumbnailConcept || '',
          suggestedPinnedComment: result.suggestedPinnedComment || '',
          chapters: result.chapters || [],
        },
        contextInput?.project?.video_format
      );

      return normalized[fieldName];
    },

    /**
     * Uploads a temporary local video file to the Gemini Files API, waits for video processing,
     * generates strictly grounded YouTube metadata from actual video audio & frames,
     * and ALWAYS deletes the temporary remote file afterwards.
     */
    async analyseVideoFileAndGenerateMetadata({
      filePath,
      mimeType = 'video/mp4',
      displayName = 'creator-studio-video',
      durationSeconds = null,
      width = null,
      height = null,
      aspectRatio = null,
      videoFormat = 'shorts',
      userNote = '',
      clientOverride = null,
      pollIntervalMs = 2000,
      maxPollAttempts = 45,
    }) {
      const { client, model } = clientOverride
        ? { client: clientOverride, model: getServerEnv(rawEnv).GEMINI_MODEL }
        : createGeminiClient(rawEnv);

      let uploadedFile = null;
      try {
        try {
          uploadedFile = await client.files.upload({
            file: filePath,
            config: {
              mimeType,
              displayName: String(displayName || 'creator-studio-video').slice(0, 80),
            },
          });
        } catch (error) {
          const safeMsg = redactSensitiveText(error?.message || '');
          const status = Number(error?.status || error?.statusCode || 502);
          if (status === 429 || /quota|rate/i.test(safeMsg)) {
            throw new AiProviderError(
              'AI_RATE_LIMITED',
              'AI assistant rate limit reached. Please wait a moment and try again.',
              429
            );
          }
          if (status === 401 || status === 403 || /api key/i.test(safeMsg)) {
            throw new AiProviderError(
              'AI_AUTH_FAILED',
              'AI credentials could not be verified. Check your server AI key configuration.',
              502
            );
          }
          throw new AiProviderError(
            'AI_VIDEO_UPLOAD_FAILED',
            'Could not send your video to the AI assistant for analysis. Please try again.',
            502
          );
        }

        let activeFile = uploadedFile;
        let attempts = 0;
        while (activeFile?.state === 'PROCESSING' && attempts < maxPollAttempts) {
          if (pollIntervalMs > 0) {
            await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
          }
          activeFile = await client.files.get({ name: activeFile.name });
          attempts += 1;
        }

        if (activeFile?.state === 'FAILED') {
          throw new AiProviderError(
            'AI_VIDEO_PROCESSING_FAILED',
            'The AI assistant could not process this video file. Try exporting as standard MP4 (H.264/AAC) and retry.',
            422
          );
        }

        if (activeFile?.state === 'PROCESSING') {
          throw new AiProviderError(
            'AI_VIDEO_TIMEOUT',
            'AI video analysis is taking longer than expected. Please try again with a shorter clip or retry in a moment.',
            504
          );
        }

        if (!activeFile?.uri) {
          throw new AiResponseValidationError(
            'AI assistant did not return a valid video reference for analysis.'
          );
        }

        const prompt = buildDirectVideoAnalysisPrompt({
          durationSeconds,
          width,
          height,
          aspectRatio,
          videoFormat,
          userNote,
        });

        const { response } = await generateContentWithModelRotation({
          client,
          primaryModel: model,
          contents: [
            createPartFromUri(activeFile.uri, activeFile.mimeType || mimeType),
            prompt,
          ],
          config: {
            systemInstruction: DIRECT_VIDEO_SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: DIRECT_VIDEO_METADATA_GEMINI_SCHEMA,
            temperature: 0.35,
          },
          defaultErrorCode: 'AI_ANALYSIS_FAILED',
          defaultErrorMessage:
            'AI assistant could not analyse this video right now. Please try again.',
        });

        const rawText = typeof response?.text === 'string' ? response.text.trim() : '';
        if (!rawText) {
          throw new AiResponseValidationError('AI assistant returned an empty response.');
        }

        let parsedJson;
        try {
          parsedJson = JSON.parse(rawText);
        } catch {
          throw new AiResponseValidationError();
        }

        const validated = directVideoMetadataSchema.safeParse(parsedJson);
        if (!validated.success) {
          throw new AiResponseValidationError(
            'AI assistant returned incomplete video details. Please try again.'
          );
        }

        return normalizeDirectVideoMetadata(validated.data, videoFormat);
      } finally {
        if (uploadedFile?.name && typeof client?.files?.delete === 'function') {
          await client.files.delete({ name: uploadedFile.name }).catch(() => {});
        }
      }
    },
  };
}
