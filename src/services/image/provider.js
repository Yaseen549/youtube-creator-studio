import { getServerEnv } from '@/lib/env';
import { createNullImageProvider } from '@/services/image/nullProvider';

/**
 * Image generation provider abstraction.
 * Keeps IMAGE_PROVIDER=none initially so AI thumbnail generation is never faked.
 */
export function getImageProvider(providerOverride, rawEnv = process.env) {
  if (providerOverride) {
    return providerOverride;
  }

  const env = getServerEnv(rawEnv);
  const name = (env.IMAGE_PROVIDER || 'none').trim().toLowerCase();

  if (name === 'none' || !name) {
    return createNullImageProvider();
  }

  throw new Error(`Image provider "${name}" is not integrated yet.`);
}
