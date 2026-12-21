---
name: plain-language-product
description: >-
  Terminology and UX copy rules that keep infrastructure jargon out of the
  Creator Studio user interface. Read before writing any UI label, button,
  tooltip, banner, status message, or error notification.
---

# Plain-Language Product Copy

End-users inside Creator Studio are video creators, not system administrators. Ordinary UI text must follow `.agents/rules/ui-language.md` and describe **outcomes and actions** in clear human language, never internal libraries, env vars, or protocols.

## Forbidden Terms in Ordinary UI Copy

Do NOT display raw env variable names or technical jargon in ordinary user-facing labels, buttons, empty states, or error notifications:

- `GEMINI_API_KEY`, `YOUTUBE_API_KEY`, `GOOGLE_CLIENT_SECRET`, `OWNER_SESSION_SECRET`, `DATABASE_PATH`, `STORAGE_PATH`
- SQLite, Database migration, Database, Backend service, Infrastructure, Environment variable
- Gemini API, API endpoint, Metadata generation API, API quota exceeded
- Google OAuth, OAuth, Refresh token, Refresh token expired, Resumable upload protocol, FFprobe

## Preferred User-Facing Language

| Internal Concept | User-Facing Copy |
|---|---|
| `DATABASE_PATH` / SQLite / `STORAGE_PATH` | Saved projects / Local library storage |
| `GEMINI_API_KEY` missing / Gemini API | AI setup required / AI assistant |
| `YOUTUBE_API_KEY` / Google OAuth | YouTube setup required / Connect YouTube account |
| Refresh token expired / revoked | Your YouTube connection needs your attention — please reconnect your account |
| FFprobe unavailable | Detailed codec and frame rate analysis is unavailable here |
| API quota exceeded | Daily publishing limit reached |
| API / server error | Something went wrong — please try again |

## Boundaries & Exceptions

- **Never hide real permissions or risks:** When connecting YouTube or publishing publicly, state clearly what access is requested and what will happen.
- **Developer & Self-Hosting Documentation:** Exact environment variable names and technical architecture belong in `README.md`, `docs/`, `.env.example`, and server logs — never in ordinary creator UI.
