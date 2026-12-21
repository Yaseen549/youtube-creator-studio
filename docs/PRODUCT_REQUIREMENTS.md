# Product Requirements Document (PRD) — Creator Studio

## 1. Product Vision

**Creator Studio** is a simple, self-hosted, open-source AI-powered YouTube video preparation and publishing studio. Instead of requiring external database services or multi-tenant SaaS accounts, it runs cleanly on Node.js with **SQLite** and **local filesystem storage**, adding Gemini AI and Google OAuth / YouTube Data API v3 only for the features that need them.

**Primary Flow:**
`Select Video -> Import & Inspect -> Save to Library -> Generate Metadata -> Review & Edit -> Publish or Schedule`

### Target Deployment Model
- **Self-Hosted Single-Owner:** Each instance stores projects in local SQLite (`DATABASE_PATH`) and MP4 videos / thumbnail assets in local filesystem storage (`STORAGE_PATH`).
- **BYOK Credentials:** Gemini and Google OAuth keys are supplied per installation via server environment variables.
- **Primary Format:** YouTube Shorts (`1080 × 1920`, `9:16` vertical, `30 FPS`, up to `3 minutes`), plus standard `16:9` and `1:1` videos.

---

## 2. Core Principles & Constraints

1. **JavaScript only:** No TypeScript anywhere in the codebase.
2. **Zero external DB requirement:** SQLite + local filesystem storage initialize automatically with zero external setup.
3. **Explicit creator control:** Never publish publicly automatically; default privacy to `Private`.
4. **Truthful inspection & status:** Never fabricate FFprobe codec/FPS values when FFprobe is missing, and never mark a video `Published` before YouTube Data API v3 confirms it.
5. **Plain-language UI:** Follow `.agents/rules/ui-language.md` — never show raw env var names or infra jargon in ordinary user-facing copy.

---

## 3. Current Implemented & Planned Scope

| Area | Capabilities | Status |
|---|---|---|
| **Foundation (Phase 1)** | Next.js App Router (JS), Tailwind design system, owner passcode + HMAC `HttpOnly` cookie, CSRF & rate limiting, SQLite + local storage architecture | **Implemented** |
| **Video Import & Library (Phase 2)** | Drag/drop & picker MP4 import, extension/MIME/size/`ftyp` validation, server storage under `STORAGE_PATH`, optional FFprobe inspection with graceful fallback, SHA-256 duplicate check, HTTP `Range` preview streaming, search/filter/sort Library, `/library/[id]` detail & edit/delete, script `.txt/.md/.srt/.vtt/.json` import, Drafts | **Implemented** |
| **AI Metadata (Phase 3)** | Gemini BYOK integration, structured titles (3+), descriptions, hashtags, tags, category, playlist suggestion, thumbnail ideas, pinned comment, per-field regeneration | **Planned** |
| **Thumbnails & Assets (Phase 4)** | Thumbnail upload/preview/validation, local asset storage (`STORAGE_PATH/assets`), optional image provider abstraction (`IMAGE_PROVIDER=none` initially) | **Planned** |
| **YouTube Integration (Phase 5)** | Google OAuth 2.0 (`youtube.upload` + `youtube.readonly`), encrypted refresh tokens in SQLite, channel badge & disconnect/reconnect | **Planned** |
| **Publishing Manager (Phase 6)** | Confirmation summary, Privacy (`Private` default) + separate Schedule (`Date`/`Time`/`Timezone`), resumable `videos.insert`, processing poller, `thumbnails.set`, history & safe retries | **Planned** |
| **Open-Source Release (Phase 7)** | Full test suite, security audit, contributor guides, issue/PR templates, optional Docker, license selection | **Planned** |
