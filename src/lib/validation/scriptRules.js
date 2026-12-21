/**
 * Script parsing & validation helpers for Workflow A (manual entry or .txt/.md/.srt/.json).
 */

const SUPPORTED_SCRIPT_EXTENSIONS = ['.txt', '.md', '.srt', '.vtt', '.json'];

/**
 * Extracts clean readable narration text from uploaded script/subtitle/project files.
 * @param {string} filename
 * @param {string} rawContent
 * @returns {{ valid: boolean, text: string, error?: string }}
 */
export function parseScriptFileContent(filename, rawContent) {
  const lower = (filename || '').trim().toLowerCase();
  const hasSupportedExt = SUPPORTED_SCRIPT_EXTENSIONS.some((ext) => lower.endsWith(ext));

  if (!hasSupportedExt) {
    return {
      valid: false,
      text: '',
      error: 'Please choose a .txt, .md, .srt, .vtt, or .json script file.',
    };
  }

  const text = typeof rawContent === 'string' ? rawContent.trim() : '';
  if (!text) {
    return {
      valid: false,
      text: '',
      error: 'The selected script file is empty.',
    };
  }

  if (lower.endsWith('.json')) {
    try {
      const parsed = JSON.parse(text);
      const extracted =
        parsed.script ||
        parsed.scriptText ||
        parsed.script_text ||
        parsed.narration ||
        parsed.transcript ||
        parsed.text ||
        parsed.content;
      if (typeof extracted === 'string' && extracted.trim()) {
        return { valid: true, text: extracted.trim() };
      }
      return {
        valid: true,
        text: JSON.stringify(parsed, null, 2),
      };
    } catch {
      return {
        valid: false,
        text: '',
        error: 'The JSON file could not be read. Check that it is valid JSON.',
      };
    }
  }

  if (lower.endsWith('.srt') || lower.endsWith('.vtt')) {
    const cleaned = text
      .replace(/^WEBVTT[^\n]*\n?/i, '')
      .replace(/^\d+\s*$/gm, '')
      .replace(/^\d{2}:\d{2}[:.]\d{2}[.,]\d{3}\s*-->\s*\d{2}:\d{2}[:.]\d{2}[.,]\d{3}[^\n]*$/gm, '')
      .replace(/<[^>]+>/g, '')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .join('\n');

    return cleaned
      ? { valid: true, text: cleaned }
      : { valid: false, text: '', error: 'No spoken text was found inside this subtitle file.' };
  }

  return { valid: true, text };
}
