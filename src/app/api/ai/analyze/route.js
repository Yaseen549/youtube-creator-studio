import { NextResponse } from 'next/server';
import { z } from 'zod';
import { checkRateLimit } from '@/services/security/rateLimit';
import { requireOwnerSession } from '@/services/security/session';
import {
  AiNotConfiguredError,
  AiProviderError,
  AiResponseValidationError,
} from '@/services/ai/geminiProvider';
import {
  analyzeProjectContext,
  MissingContextError,
  ProjectNotFoundError,
} from '@/services/ai/metadataService';

const analyzeSchema = z.object({
  projectId: z.string().uuid('Invalid project identifier.'),
});

function mapAiErrorResponse(error) {
  if (error instanceof ProjectNotFoundError) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: error.code, message: error.message } },
      { status: 404 }
    );
  }
  if (error instanceof MissingContextError) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: error.code, message: error.message } },
      { status: 422 }
    );
  }
  if (error instanceof AiNotConfiguredError) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: error.code, message: error.message } },
      { status: 503 }
    );
  }
  if (error instanceof AiResponseValidationError) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: error.code, message: error.message } },
      { status: 502 }
    );
  }
  if (error instanceof AiProviderError) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: error.code, message: error.message } },
      { status: error.status || 502 }
    );
  }
  return NextResponse.json(
    {
      ok: false,
      data: null,
      error: {
        code: 'AI_ANALYSIS_FAILED',
        message: 'Something went wrong while analysing your video — please try again.',
      },
    },
    { status: 500 }
  );
}

export async function POST(request) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) return auth.response;

  const rate = checkRateLimit('ai:global', { limit: 30, windowMs: 15 * 60 * 1000 });
  if (!rate.allowed) {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'RATE_LIMITED',
          message: `Too many AI requests. Please wait ${rate.retryAfterSeconds} seconds.`,
        },
      },
      { status: 429 }
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'INVALID_BODY', message: 'Invalid request.' } },
      { status: 400 }
    );
  }

  const parsed = analyzeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: { code: 'VALIDATION_ERROR', message: parsed.error.issues[0]?.message || 'Invalid project ID.' },
      },
      { status: 400 }
    );
  }

  try {
    const result = await analyzeProjectContext({ projectId: parsed.data.projectId });
    return NextResponse.json(
      { ok: true, data: result, error: null },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    return mapAiErrorResponse(error);
  }
}
