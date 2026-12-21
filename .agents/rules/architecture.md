# Architecture Rules (Permanent)

**Purpose:** Maintain Creator Studio's simple, self-hosted, open-source architecture.

## Mandatory Rules

- **Next.js App Router and JavaScript only** (never introduce TypeScript `.ts`, `.tsx`, or `tsconfig.json`).
- **SQLite** for local database persistence (`DATABASE_PATH`, outside the source-code directory).
- **Local filesystem** for original MP4 videos and generated thumbnail/media assets (`STORAGE_PATH`).
- **Gemini API** (server-side, BYOK) for AI analysis and metadata generation.
- **YouTube Data API v3 and Google OAuth 2.0** for YouTube channel connection and publishing.
- **No Supabase.**
- **No mandatory external database.**
- **No unnecessary cloud infrastructure.**
- **No SaaS billing or multi-user SaaS assumptions.**
- Keep integrations modular behind clean service boundaries (`src/services/*`).
- Do not introduce new infrastructure without a genuine requirement.
