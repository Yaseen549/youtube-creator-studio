# UI Language Rules (Permanent)

**Purpose:** Keep the Creator Studio user interface clear, calm, and creator-friendly.

## Mandatory Rules

- Never expose raw environment variable names or secret-key identifiers in the UI.
- Never display technical configuration names such as `GEMINI_API_KEY`, `YOUTUBE_API_KEY`, `GOOGLE_CLIENT_SECRET`, `OWNER_SESSION_SECRET`, `DATABASE_PATH`, or `STORAGE_PATH` in ordinary user-facing interfaces.
- Avoid unnecessary developer jargon in user-facing labels, buttons, empty states, banners, and error notifications.
- Use understandable labels, instructions, and actionable error messages.
- Keep technical environment variable names and setup commands in developer documentation (`README.md`, `docs/`, `.env.example`) only.
- Never expose secret values, tokens, stack traces, or internal implementation details to users.
- Explain what the user needs to do rather than how the underlying infrastructure works.

## Preferred Copy Examples

- `GEMINI_API_KEY missing` → `AI setup required`
- `YOUTUBE_API_KEY missing` → `YouTube setup required`
- `OAuth token expired` → `Your YouTube connection has expired. Please reconnect your account.`
- `DATABASE_PATH not configured` → `Local storage needs setup.`
