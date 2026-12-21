import { NextResponse } from 'next/server';
import { getIntegrationReadiness } from '@/lib/env';

export async function GET() {
  const readiness = getIntegrationReadiness();
  return NextResponse.json({
    ok: true,
    data: {
      status: 'healthy',
      phase: 1,
      authMode: readiness.phase1.mode,
    },
    error: null,
  });
}
