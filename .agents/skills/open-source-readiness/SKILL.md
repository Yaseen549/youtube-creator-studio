---
name: open-source-readiness
description: >-
  BYOK (Bring Your Own API Keys), self-hosting neutrality, secret hygiene, and
  open-source contributor standards for Creator Studio. Read before modifying
  environment configuration, external service wiring, branding, or setup docs.
---

# Open-Source Readiness (BYOK & Self-Hosting)

Creator Studio is designed so any developer or creator can clone the repository, run immediately with local SQLite and local filesystem storage, optionally configure their own Gemini and Google Cloud credentials, and operate their own independent instance.

## Mandatory Standards

1. **Zero Personal Coupling & Zero Mandatory External DB:**
   - Never hardcode personal names, personal YouTube handles, personal channel IDs, or private URLs in source code, default prompts, or docs.
   - Use local SQLite (`DATABASE_PATH`) and local filesystem storage (`STORAGE_PATH`) so the video library works immediately with zero external database setup.
2. **Bring Your Own API Keys (BYOK):**
   - External service credentials (`GEMINI_API_KEY`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`, `YOUTUBE_API_KEY`, `TOKEN_ENCRYPTION_KEY`, `OWNER_ACCESS_PASSWORD`, `OWNER_SESSION_SECRET`) must be read from server environment variables.
   - Validate required variables per capability with clear diagnostic messages without exposing secret values.
3. **Strict Secret Hygiene:**
   - Keep `.env.local`, SQLite databases, uploaded videos, and generated assets in `.gitignore`.
   - Maintain `.env.example` with complete variable names and safe empty/non-secret placeholders only.
   - Never prefix server secrets with `NEXT_PUBLIC_`, never return them in API responses, and never print them in logs.
4. **YouTube OAuth vs. API Key Clarity:**
   - Treat `YOUTUBE_API_KEY` as strictly optional for public read-only lookups.
   - Never treat an API key as upload or channel authorization — all channel uploads, thumbnails, and private reads require server-side Google OAuth 2.0.
5. **Documentation & License Discipline:**
   - Keep `README.md`, `.env.example`, `docs/`, `.agents/rules/`, and `.agents/skills/` synchronized.
   - Never select or commit an open-source `LICENSE` file without explicit owner approval.
