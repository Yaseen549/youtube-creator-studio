import { NextResponse } from 'next/server';
import { requireOwnerSession } from '@/services/security/session';
import {
  cleanupDirectTempSession,
  isValidSessionId,
} from '@/services/storage/directTempStorage';

export async function DELETE(request, context) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) return auth.response;

  const { sessionId } = await context.params;
  if (!isValidSessionId(sessionId)) {
    return NextResponse.json(
      {
        ok: false,
        data: null,
        error: {
          code: 'INVALID_SESSION_ID',
          message: 'Invalid temporary session identifier.',
        },
      },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const removed = await cleanupDirectTempSession(sessionId);
  return NextResponse.json(
    { ok: true, data: { removed }, error: null },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
