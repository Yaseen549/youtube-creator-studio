# Testing Strategy — Creator Studio

## 1. Automated Test Suite (`npm test` — Vitest)

| Test Suite | Coverage |
|---|---|
| `tests/env.test.js` | Neutral open-source defaults, `YOUTUBE_API_KEY` vs. OAuth separation, non-leaking `validateCapabilityEnv()` checks |
| `tests/security.test.js` | AES-256-GCM encryption/decryption, HMAC session signing & logout JTI revocation, fail-closed auth boundary, CSRF same-origin validation, `requireOwnerSession()`, rate limiting, log redaction |
| `tests/sqlite-storage.test.js` | Fresh SQLite auto-initialization, ordered `schema_migrations`, parameterized queries & transaction rollback, `resolveSafeStoragePath` path-traversal rejection, MP4 `storeUploadedVideo` temp cleanup, end-to-end `importProjectWithVideo` + `listProjects` + reopen + `updateProjectDetails` + `deleteProject` disk cleanup |
| `tests/video.test.js` | MP4 `ftyp` validation, file size/extension limits, Shorts (`9:16`) vs. standard (`16:9`) classification, FFprobe JSON parsing, missing FFprobe graceful fallback, `.txt`/`.srt`/`.json` script parsing |
| `tests/projects-api.test.js` | Route-level auth (`401`), `POST /api/videos/inspect` validation & missing-FFprobe contract, `POST /api/projects` multipart import -> `GET /api/projects` -> `GET /api/projects/[id]` -> `GET /api/videos/[id]/stream` (`206` Range) -> `PATCH` -> `DELETE` |
| `tests/ai-metadata.test.js` | Gemini schema normalization & Zod bounds, `422 NEEDS_CONTEXT` guard, `503 AI_NOT_CONFIGURED` guard, manual-edit protection (`edited_fields`), per-field regeneration, and `/api/ai/*` + `/api/projects/[id]/metadata` route contracts |
| `tests/thumbnails.test.js` | JPEG/PNG magic bytes, PNG IHDR / JPEG SOF dimension extraction, Shorts aspect guidance, `IMAGE_PROVIDER=none` (`501`) contract, and `/api/thumbnails` + `/api/assets/[id]` upload, switch, stream, download & disk cleanup |
| `tests/youtube-oauth.test.js` | OAuth PKCE & state CSRF validation, callback success/failure, AES-256-GCM token encryption, token refresh & expiry handling, channel/playlists/categories retrieval, disconnect revocation, unauthorized (`401`) & missing-config (`503`) guards, and setup guide sync checks |
| `tests/publishing-manager.test.js` | Phase 6 OAuth scope upgrade (`youtube.upload`), publish metadata/visibility/schedule validation, chunked resumable upload streaming, interrupted upload resume without duplicate video, processing state truthfulness, thumbnail failure + thumbnail-only retry, SQLite `publishing_history` filtering, and `/api/publish*` auth/CSRF guards |
| `tests/direct-publish.test.js` | One-click direct publishing: temporary video/thumbnail storage & cleanup (MP4/MOV/WebM, zero permanent library entries), Gemini multimodal video analysis with Files API upload/poll/cleanup, direct resumable upload + thumbnail + history persistence, interrupted retry, auth/CSRF/session cleanup routes |

---

## 2. Manual & End-to-End Verification Checklist

1. Fresh install initializes SQLite (`DATABASE_PATH`) and `STORAGE_PATH` with zero external database setup.
2. Owner authentication unlocks workspace when `OWNER_ACCESS_PASSWORD` is set.
3. Importing a valid MP4 stores the file under `STORAGE_PATH/videos/`, writes `projects` + `videos` + `scripts` in SQLite, and surfaces the video in `/library` and `/drafts`.
4. Refreshing the browser and restarting `npm run dev` / `npm run start` preserves the imported video, details, and `/api/videos/[id]/stream` playback.
5. Missing FFprobe degrades gracefully without fabricating codec, FPS, or bitrate values.
6. Deleting a project removes both SQLite rows and the physical MP4 file on disk.
7. `npm test`, `npm run lint`, and `npm run build` all pass cleanly.
