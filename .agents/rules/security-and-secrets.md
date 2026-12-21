# Security and Secrets Rules (Permanent)

**Purpose:** Protect credentials, OAuth tokens, and private creator media across every phase.

## Mandatory Rules

- All secrets (`OWNER_ACCESS_PASSWORD`, `OWNER_SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, `GEMINI_API_KEY`, `GOOGLE_CLIENT_SECRET`, `YOUTUBE_API_KEY`) must remain strictly server-side.
- Never use `NEXT_PUBLIC_` for credentials or sensitive configuration.
- Never hardcode credentials, passwords, personal handles, or private keys.
- Never expose secrets in API responses, logs, browser console output, or error messages.
- Never commit `.env.local`, `.env`, SQLite database files, uploaded MP4 videos, generated private assets, or credential files.
- Update `.gitignore` whenever new sensitive files or local storage locations are introduced.
- Validate and sanitize all user-provided inputs and uploaded files on the server.
- Enforce owner authentication (`HttpOnly` HMAC-SHA256 session cookie), same-origin CSRF checks, and path-traversal protection on all protected API routes and local file access.
- Keep Google OAuth separate from `YOUTUBE_API_KEY`: an API key never grants upload or private channel authorization.
