# Security Architecture — Creator Studio

## 1. Trust Boundaries & Secret Isolation

Creator Studio runs as a single-owner self-hosted Node.js application. Every secret stays strictly on the server:

- **Browser never receives:** `OWNER_ACCESS_PASSWORD`, `OWNER_SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, `GEMINI_API_KEY`, `GOOGLE_CLIENT_SECRET`, `YOUTUBE_API_KEY`, OAuth `access_token`, or OAuth `refresh_token`.
- **No `NEXT_PUBLIC_` secrets:** Zero sensitive environment variables use `NEXT_PUBLIC_`.
- **Zero Supabase / External DB Keys:** All persistence stays inside local SQLite (`DATABASE_PATH`) and local disk (`STORAGE_PATH`), accessible only from server modules.

---

## 2. Single-Owner Authentication, CSRF & Rate Limiting

- **Owner Passcode (`OWNER_ACCESS_PASSWORD`):** Verified via constant-time SHA-256 comparison in [session.js](../src/services/security/session.js).
- **Fail-Closed Production Boundary:** Local `dev_open` convenience mode activates **only** when `NODE_ENV === 'development'`, zero cloud deployment markers exist, and `APP_BASE_URL` is loopback. All other environments fail closed (`503`) if auth secrets are missing.
- **Session Cookie:** `creator_studio_session` signed with HMAC-SHA256 (`OWNER_SESSION_SECRET`) with a unique `jti`, `HttpOnly`, `SameSite=Lax`, `Secure` (in production), 7-day TTL, and in-process logout revocation.
- **Defense-in-Depth:** Both [middleware.js](../src/middleware.js) and `requireOwnerSession(request)` inside Route Handlers verify the session and same-origin CSRF headers (`Origin`, `Referer`, `Sec-Fetch-Site`).
- **Rate Limiting:** Sliding-window per-IP + global rate limiting on `POST /api/auth/login` (`rateLimit.js`).

---

## 3. Filesystem, Path-Traversal & SQLite Safety

- **Path Traversal Prevention:** [storageService.js](../src/services/storage/storageService.js) rejects null bytes, absolute paths, and `..` segments, verifying every resolved path stays inside `STORAGE_PATH`.
- **Safe Filenames & Atomic Imports:** Uploaded MP4s are streamed to `STORAGE_PATH/temp/<uuid>.part`, verified for `MAX_VIDEO_SIZE_MB` and ISO-BMFF `ftyp` header bytes, hashed (`SHA-256`), and atomically moved to `STORAGE_PATH/videos/<uuid>.mp4`.
- **SQLite Parameterized Queries & Transactions:** All SQLite statements use bound `?` parameters (`node:sqlite` `DatabaseSync`) with `PRAGMA foreign_keys = ON` and `BEGIN IMMEDIATE` transactions.
- **YouTube OAuth Token Encryption (Phase 5):** Refresh tokens will be encrypted with `AES-256-GCM` using `TOKEN_ENCRYPTION_KEY` stored outside SQLite, and `YOUTUBE_API_KEY` is never accepted as upload authorization.
