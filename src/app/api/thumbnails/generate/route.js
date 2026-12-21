import { NextResponse } from 'next/server';
import { z } from 'zod';
import { requireOwnerSession } from '@/services/security/session';
import { ImageProviderNotConfiguredError } from '@/services/image/nullProvider';
import { getImageProvider } from '@/services/image/provider';

const generateImageSchema = z.object({
  projectId: z.string().uuid('Invalid project identifier.'),
  prompt: z.string().trim().min(1).max(1000).optional(),
});

export async function POST(request) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) return auth.response;

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'INVALID_BODY', message: 'Invalid request.' } },
      { status: 400 }
    );
  }

  const parsed = generateImageSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'VALIDATION_ERROR', message: 'Invalid thumbnail request.' } },
      { status: 400 }
    );
  }

  try {
    const provider = getImageProvider();
    const generated = await provider.generateThumbnailImage(parsed.data);
    return NextResponse.json(
      { ok: true, data: generated, error: null },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    if (error instanceof ImageProviderNotConfiguredError) {
      return NextResponse.json(
        { ok: false, data: null, error: { code: error.code, message: error.message } },
        { status: 501, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'IMAGE_GENERATION_FAILED',
          message: 'Could not generate a thumbnail image right now.',
        },
      },
      { status: 502 }
    );
  }
}
