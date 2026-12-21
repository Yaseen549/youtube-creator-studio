# Development Roadmap — Creator Studio

```mermaid
flowchart LR
    P1["Phase 1<br/>Foundation"] --> P2["Phase 2<br/>Video Import & Library"]
    P2 --> P3["Phase 3<br/>AI Metadata Generation"]
    P2 --> P4["Phase 4<br/>Thumbnail & Asset Studio"]
    P1 --> P5["Phase 5<br/>YouTube Integration"]
    P3 --> P6["Phase 6<br/>Publishing Manager"]
    P4 --> P6
    P5 --> P6
    P6 --> P7["Phase 7<br/>Open-Source Release"]
```

---

### Phase 1 — Foundation *(Complete)*
- Next.js App Router (JavaScript) application foundation & reusable UI design system.
- Owner authentication (`OWNER_ACCESS_PASSWORD` + HMAC-SHA256 `HttpOnly` cookie, CSRF, rate limiting).
- Environment configuration (`.env.example`, `src/lib/env.js`).
- Git and repository setup with secret protection (`.gitignore`, `.agents/rules/*`).
- SQLite database architecture (`src/lib/db/*`) and local filesystem storage architecture (`src/services/storage/*`).
- Documentation and contributor guidelines.

### Phase 2 — Video Import and Library *(Complete)*
- MP4 import (drag-and-drop, file picker, duplicate SHA-256 detection).
- Server-side local file storage (`STORAGE_PATH/videos/`).
- Video validation (extension, MIME, `MAX_VIDEO_SIZE_MB`, ISO-BMFF `ftyp` header check).
- Optional FFprobe inspection with graceful fallback when unavailable.
- SQLite persistence (`projects`, `videos`, `scripts`).
- Video library (`/library`) with search, format/status filters, sorting, and HTTP `Range` preview streaming.
- Video details & preview (`/library/[id]`), script management, and draft management (`/drafts`).

### Phase 3 — AI Metadata Generation *(Complete)*
- Gemini integration (`@google/genai`, BYOK) behind `src/services/ai/provider.js`.
- Grounded content understanding (`POST /api/ai/analyze`) and complete metadata generation (`POST /api/ai/generate`) with 422 missing-context guard and Zod schema validation.
- Generate video titles (3+ options), short/long descriptions, tags, hashtags, category, playlist suggestion, thumbnail text/concept, pinned comment suggestion, and optional chapters.
- Edit and regenerate individual fields (`POST /api/ai/regenerate`) while protecting manual edits (`edited_fields`).
- Save metadata drafts in SQLite (`video_metadata` via `PATCH /api/projects/[id]/metadata`).

### Phase 4 — Thumbnail and Asset Studio *(Complete)*
- Thumbnail upload (`POST /api/thumbnails`), magic-byte & size validation (`<= 50 MiB`), pure-JS PNG/JPEG dimension extraction, and preview/download/replacement/deletion (`PATCH`/`DELETE /api/assets/[id]`, `GET /api/assets/[id]/file`).
- Local asset storage (`STORAGE_PATH/assets/` + SQLite `assets` table).
- Image provider abstraction (`src/services/image/provider.js`, `nullProvider.js` with `IMAGE_PROVIDER=none` initially returning honest `501` until an image provider is integrated).

### Phase 5 — YouTube Integration *(Complete)*
- Google OAuth 2.0 Web Client flow (`https://www.googleapis.com/auth/youtube.readonly` only in Phase 5; `youtube.upload` reserved for Phase 6) with PKCE + HMAC-signed state cookie CSRF validation.
- Connect and disconnect channels cleanly (with Google OAuth revocation support).
- Encrypted OAuth refresh token storage (`AES-256-GCM`) in SQLite `youtube_connections` and server-side token refresh.
- Display connected channel details (`channel_title`, avatar, ID, description, subscriber/video counts), playlists, and categories, plus beginner-friendly `docs/GOOGLE_CLOUD_SETUP.md` and `/integrations/youtube/setup` guide.

### Phase 6 — Publishing Manager *(Complete)*
- Upgraded OAuth 2.0 consent flow to request `youtube.readonly` + `youtube.upload` (`include_granted_scopes=true`) with clean reauthorization for read-only connections.
- Chunked local-disk-streamed resumable `videos.insert` upload (`YOUTUBE_UPLOAD_CHUNK_BYTES`, constant memory buffer) + `videos.list` processing status verification + `thumbnails.set` custom thumbnail attachment.
- Metadata, visibility (`Private` default), audience (`Made for Kids` / `Not Made for Kids`), and scheduled publishing (`publishAt` + `private` enforcement + timezone conversion) validation via [`publishRules.js`](../src/lib/validation/publishRules.js).
- SQLite `publishing_jobs` & `publishing_history` persistence (migration `20261221190000`), duplicate prevention, partial-byte resume, thumbnail-only retry, `/publish` Publishing Manager UI, live `/create` publishing, and `/history` management.

### Phase 7 — Open-Source Release *(Next)*
- Complete automated & end-to-end tests.
- Security review.
- Installation documentation, contribution guidelines (`CONTRIBUTING.md`), and issue/PR templates.
- Optional Docker support (`Dockerfile` / `docker-compose.yml` with persistent volumes).
- Open-source license selection (with owner approval) and GitHub release preparation.
