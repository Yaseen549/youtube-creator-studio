import { NextResponse } from 'next/server';
import { z } from 'zod';
import { parseScriptFileContent } from '@/lib/validation/scriptRules';
import { requireOwnerSession } from '@/services/security/session';
import { updateProjectDetails } from '@/services/projects/projectService';

const uuidSchema = z.string().uuid('Invalid project identifier.');

export async function POST(request, { params }) {
  const auth = await requireOwnerSession(request);
  if (!auth.authorized) return auth.response;

  const { id } = await params;
  if (!uuidSchema.safeParse(id).success) {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'INVALID_ID', message: 'Project not found.' } },
      { status: 400 }
    );
  }

  let scriptText = '';
  let scriptSource = 'manual';
  let scriptFilename = null;

  const contentType = request.headers.get('content-type') || '';
  if (contentType.includes('multipart/form-data')) {
    const formData = await request.formData();
    const file = formData.get('file');
    if (!file || typeof file.text !== 'function') {
      return NextResponse.json(
        { ok: false, data: null, error: { code: 'MISSING_FILE', message: 'Please choose a script file.' } },
        { status: 400 }
      );
    }
    const rawText = await file.text();
    const parsedFile = parseScriptFileContent(file.name, rawText);
    if (!parsedFile.valid) {
      return NextResponse.json(
        { ok: false, data: null, error: { code: 'INVALID_SCRIPT', message: parsedFile.error } },
        { status: 400 }
      );
    }
    scriptText = parsedFile.text;
    scriptSource = 'file';
    scriptFilename = file.name || null;
  } else {
    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json(
        { ok: false, data: null, error: { code: 'INVALID_BODY', message: 'Invalid script data.' } },
        { status: 400 }
      );
    }
    scriptText = typeof body.scriptText === 'string' ? body.scriptText.trim() : '';
    scriptSource = scriptText ? body.scriptSource || 'manual' : 'none';
    scriptFilename = typeof body.scriptFilename === 'string' ? body.scriptFilename : null;
  }

  try {
    const updated = updateProjectDetails(id, {
      scriptText: scriptText || null,
      scriptSource,
      scriptFilename,
    });
    if (!updated) {
      return NextResponse.json(
        { ok: false, data: null, error: { code: 'NOT_FOUND', message: 'Project not found.' } },
        { status: 404 }
      );
    }

    return NextResponse.json(
      { ok: true, data: { project: updated }, error: null },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch {
    return NextResponse.json(
      { ok: false, data: null, error: { code: 'SAVE_FAILED', message: 'Could not save script.' } },
      { status: 500 }
    );
  }
}
