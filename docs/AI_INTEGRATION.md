# AI Service Design & Integration — Creator Studio (Phase 3 Plan)

## 1. Architecture & Provider Abstraction

AI capabilities run strictly on the server under `src/services/ai/`. No Gemini SDK calls or `GEMINI_API_KEY` values ever reach the browser.

- **Initial Provider:** `@google/genai` (configurable via `GEMINI_MODEL`, default `gemini-2.5-flash`).
- **Context Priority Order:**
  1. Saved script (`scripts.content`)
  2. User topic notes (`projects.user_context`)
  3. Inspected video specs (`videos` duration, resolution, aspect ratio)
  4. Audio transcription / frame analysis (`[Optional]` when needed)
- **Missing Context Guard:** If both `scripts.content` and `projects.user_context` are empty, `/api/ai/generate` returns `422 NEEDS_CONTEXT` instead of guessing from the filename.
- **Structured JSON + Zod Validation:** Every Gemini response uses `responseMimeType: "application/json"` + `responseSchema` and is validated with Zod before saving into SQLite `video_metadata`.
- **Manual-Edit Preservation:** `video_metadata.edited_fields` tracks user edits so single-field regeneration and bulk regeneration never silently overwrite manual changes.
- **Image Provider Abstraction:** `IMAGE_PROVIDER=none` initially (`nullProvider.js`); thumbnail concepts/text are generated while manual image uploads are stored in `STORAGE_PATH/assets/` and `assets`.
