import { getServerEnv } from '@/lib/env';
import { createGeminiProvider } from '@/services/ai/geminiProvider';

/**
 * Returns the configured server-side AI provider implementation.
 * Abstracts provider specifics so future AI providers can be added cleanly.
 */
export function getAiProvider(providerOverride, rawEnv = process.env) {
  if (providerOverride) {
    return providerOverride;
  }

  const env = getServerEnv(rawEnv);
  const name = (env.AI_PROVIDER || 'gemini').trim().toLowerCase();

  if (name === 'gemini') {
    return createGeminiProvider(rawEnv);
  }

  throw new Error(`Unsupported AI provider: ${name}`);
}
