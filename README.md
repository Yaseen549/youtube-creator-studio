# youtube-creator-studio (Creator Studio)

> **Status: Project in Active Development (Contributions & Forks Welcome)**
>
> Creator Studio is currently **in development**. At the moment, the direct **Gemini API video recognition / video scanning and automated content generation** flow is not able to reliably recognize and scan uploaded video files to generate contents.
>
> If you know how to fix or improve the Gemini multimodal video scanning & metadata generation pipeline, **you are welcome to fork this repository, experiment, and collaborate via Pull Requests or Issues!**

**Open-source, self-hosted AI-powered YouTube video preparation and publishing platform.**

Built as a simple, self-hosted **Bring Your Own API Keys (BYOK)** studio using **Next.js, JavaScript, SQLite, local filesystem storage, Gemini API, and YouTube Data API v3 + Google OAuth**.

You can import MP4 videos, inspect properties, edit scripts, and browse your video library immediately with **zero external database setup**. Gemini and Google OAuth credentials are only needed when using AI metadata generation (Phase 3) and YouTube publishing (Phases 5–6).

> **Current Stage:** Phases 1–6 implemented locally (Next.js App Router, SQLite + local filesystem storage, Google OAuth 2.0, resumable YouTube publishing), with direct Gemini video recognition under active debugging/development.

---

## Core Creator Experience

```text
Select Video  ->  Import & Inspect  ->  Save to Library  ->  Generate Metadata  ->  Publish or Schedule
```

1. **Select & import a completed MP4 video** via drag-and-drop or file picker, validate format/size/header integrity, preview playback, and store it locally under `STORAGE_PATH`.
2. **Inspect video properties** via browser media APIs and optional local `ffprobe` (gracefully falling back when FFprobe is not installed).
3. **Attach or edit scripts** manually or by importing `.txt`, `.md`, `.srt`, `.vtt`, or `.json` files.
4. **Generate Metadata with AI** *(Phase 3)* — titles, descriptions, hashtags, search tags, category, playlist suggestion, thumbnail ideas, and pinned comment suggestion.
5. **Manage Thumbnails & Publish to YouTube** *(Phases 4–6)* — custom thumbnails, Google OAuth, resumable uploads, scheduling, and publishing history.

---

## Technology Stack

- **Frontend:** Next.js App Router, React, **JavaScript only (no TypeScript)**, Tailwind CSS, Lucide React
- **Backend:** Next.js Route Handlers, modular service layer (`src/services/*`), Zod validation
- **Database:** Local **SQLite** via Node.js built-in `node:sqlite` (`DATABASE_PATH=./data/creator-studio.db`), auto-initialized with versioned migrations
- **Media & Asset Storage:** Local filesystem (`STORAGE_PATH=./storage`) with path-traversal protection
- **AI:** Google Gemini (`@google/genai`, BYOK server-only) *(Phase 3)*
- **YouTube Integration:** YouTube Data API v3 + Google OAuth 2.0 *(Phases 5–6)*
- **Video Inspection:** Browser HTML5 Video + MP4 container check + optional local `ffprobe`

---

## Quick Start (Self-Hosted)

### 1. Clone & Install

```bash
git clone https://github.com/Yaseen549/youtube-creator-studio.git
cd youtube-creator-studio
npm install
```

### 2. Configure `.env.local` (Complete Guide)

Copy `.env.example` to `.env.local` (already gitignored):

```bash
cp .env.example .env.local
```

> **Note:** On **localhost development**, the Video Library works right away with default `DATABASE_PATH=./data/creator-studio.db` and `STORAGE_PATH=./storage`. You only need to fill in AI and YouTube keys when using those features.

#### Where to Get Each `.env.local` Value

| Variable | Where to Get It / How to Create It | Required When |
|---|---|---|
| `APP_BASE_URL` | Use `http://localhost:3000` locally, or your real domain (`https://studio.yourdomain.com`) when hosted. **No trailing slash.** | Always |
| `STUDIO_NAME` | Any display name you want in the UI (default: `Creator Studio`). | Optional |
| `OWNER_ACCESS_PASSWORD` | Choose a strong password you make up yourself to lock your workspace login screen. | **Required** if not on localhost / in production |
| `OWNER_SESSION_SECRET` | Generate a random 64-character hex key:<br>`node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` | **Required** with password / in production |
| `TOKEN_ENCRYPTION_KEY` | Run the same Node command **a second time** to generate a **different** 64-char hex key (encrypts saved YouTube tokens with AES-256-GCM). | **Required** for YouTube connection |
| `DATABASE_PATH` | Leave as `./data/creator-studio.db` (or set an absolute path on a persistent volume). | Has default |
| `STORAGE_PATH` | Leave as `./storage` (or set an absolute path on a persistent volume for MP4s & thumbnails). | Has default |
| `GEMINI_API_KEY` | Sign in to [Google AI Studio](https://aistudio.google.com/apikey), click **Create API key**, and paste it here. | Needed for AI features |
| `GEMINI_MODEL` | Leave as `gemini-2.5-flash` (the app automatically rotates fallback models if unavailable). | Optional |
| `AI_PROVIDER` | Leave as `gemini`. | Has default |
| `IMAGE_PROVIDER` | Leave as `none` (manual JPG/PNG thumbnail upload works without it). | Has default |
| `GOOGLE_CLIENT_ID` | Create a **Web application** client in [Google Auth Platform -> Clients](https://console.cloud.google.com/auth/clients). See [Google Cloud Setup Guide](docs/GOOGLE_CLOUD_SETUP.md). | **Required** for YouTube |
| `GOOGLE_CLIENT_SECRET` | Shown alongside the Client ID when creating your Web OAuth client in Google Cloud Console. | **Required** for YouTube |
| `GOOGLE_OAUTH_REDIRECT_URI` | `http://localhost:3000/api/youtube/oauth/callback` locally, or `https://your-domain.com/api/youtube/oauth/callback` when hosted. Must match Google Cloud **character-for-character**. | **Required** for YouTube |
| `YOUTUBE_API_KEY` | Optional key from [APIs & Services -> Credentials](https://console.cloud.google.com/apis/credentials) restricted to **YouTube Data API v3**. Only used for public category lookups — **never** authorizes uploads. | Optional |
| `MAX_VIDEO_SIZE_MB` | Max upload size in MB (default `512`). | Optional |
| `YOUTUBE_UPLOAD_CHUNK_BYTES` | Resumable upload chunk size in bytes (multiple of `262144`, default `3145728`). | Optional |
| `FFPROBE_PATH` | Optional full path to `ffprobe` binary if not on system `PATH`. | Optional |
| `DEFAULT_TIMEZONE` | IANA timezone such as `UTC`, `Asia/Kolkata`, `America/New_York`. | Optional |

#### What to Put vs. What NOT to Put

- **DO** put real keys **only** inside `.env.local` (never in `.env.example`, `README.md`, or code files).
- **DO** generate **two separate** 64-character hex keys for `OWNER_SESSION_SECRET` and `TOKEN_ENCRYPTION_KEY`.
- **DO NOT** wrap values in quotes unless your shell/platform requires it, and avoid trailing spaces or trailing slashes on URLs (`APP_BASE_URL` and `GOOGLE_OAUTH_REDIRECT_URI`).
- **DO NOT** prefix any secret with `NEXT_PUBLIC_` — all credentials in Creator Studio are strictly server-only.
- **DO NOT** commit `.env.local`, `.env`, `data/*.db`, or `storage/` to Git (all are excluded in `.gitignore`).
- **DO NOT** use `YOUTUBE_API_KEY` expecting video uploads to work — YouTube requires Google OAuth (`GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET`) for channel access and publishing.

---

### 3. Using Creator Studio Outside `localhost` (Custom Domain, VPS, or Hosted Server)

If you run Creator Studio on a **VPS, Docker server, reverse proxy (Nginx/Caddy/Cloudflare), or custom domain** instead of `http://localhost:3000`:

1. **Update `.env.local` URLs (use HTTPS in production):**
   ```env
   APP_BASE_URL=https://studio.yourdomain.com
   GOOGLE_OAUTH_REDIRECT_URI=https://studio.yourdomain.com/api/youtube/oauth/callback
   ```
   *(If testing over a local network IP without HTTPS, e.g. `http://192.168.1.50:3000`, note that Google OAuth restricts plain `http://` non-localhost redirect URIs and `npm run start` sets `Secure` cookies in production—so use HTTPS with a real domain or reverse proxy.)*

2. **Set Owner Auth (Mandatory outside localhost):**
   Creator Studio enforces a **fail-closed security boundary** in production (`npm run start`). You **must** set both:
   - `OWNER_ACCESS_PASSWORD` (your login password)
   - `OWNER_SESSION_SECRET` (64-char hex secret)
   Without them, production login/API routes return `503` to protect your workspace.

3. **Update Google Cloud Console OAuth Client:**
   Open [Google Auth Platform -> Clients](https://console.cloud.google.com/auth/clients) and edit your Web OAuth Client:
   - **Authorized JavaScript origins:** add `https://studio.yourdomain.com`
   - **Authorized redirect URIs:** add `https://studio.yourdomain.com/api/youtube/oauth/callback`
   - Under **Audience -> Test users**, ensure the Google email owning your YouTube channel is added while your app is in **Testing** mode.

4. **Use Persistent Disk Storage (Important):**
   Creator Studio stores data in **SQLite** (`DATABASE_PATH`) and video/thumbnail files on the **local filesystem** (`STORAGE_PATH`). Deploy on a server with persistent disk (VPS, Docker with mounted volumes, Railway/Fly.io/Render persistent disk) rather than ephemeral serverless functions. See [Deployment Guide](docs/DEPLOYMENT.md) for details.

---

### 4. Run Locally & Verify

```bash
npm test
npm run lint
npm run dev
```

Open `http://localhost:3000` (or `npm run build && npm run start` for production).

---

## Documentation Index

| Document | Purpose |
|---|---|
| [Product Requirements](docs/PRODUCT_REQUIREMENTS.md) | Vision, self-hosted scope, feature classifications, UX rules |
| [Architecture](docs/ARCHITECTURE.md) | System diagram, folder structure, API route plan, SQLite + local storage layout |
| [Workflows](docs/WORKFLOWS.md) | End-to-end & per-workflow diagrams (Import, AI, Thumbnails, OAuth, Publishing, History) |
| [Database Schema](docs/DATABASE_SCHEMA.md) | SQLite ER diagram, all 9 tables, constraints, indexes |
| [Database Changelog](docs/DATABASE_CHANGELOG.md) | Versioned SQLite migration history (`schema_migrations`) |
| [AI Integration](docs/AI_INTEGRATION.md) | Gemini BYOK design, structured JSON schemas, context priority |
| [YouTube API Setup](docs/YOUTUBE_API_SETUP.md) | YouTube Data API v3 setup, quota buckets, resumable uploads, Shorts rules |
| [Google Cloud Setup Guide](docs/GOOGLE_CLOUD_SETUP.md) | Step-by-step beginner guide for Google Cloud, OAuth 2.0, keys, and `.env.local` |
| [Google OAuth Setup](docs/GOOGLE_OAUTH_SETUP.md) | OAuth 2.0 consent screen, scopes, PKCE/CSRF, AES-256-GCM token storage |
| [Security](docs/SECURITY.md) | Secret isolation, owner auth, path-traversal protection, encryption |
| [Deployment](docs/DEPLOYMENT.md) | Self-hosting requirements, SQLite & persistent volume guidance |
| [Testing](docs/TESTING.md) | Automated tests & end-to-end verification checklist |
| [Development Phases](docs/DEVELOPMENT_PHASES.md) | Updated 7-phase roadmap & acceptance criteria |
| [Environment Example](.env.example) | Complete environment variable template |

---

## Project Rules & Skills

Permanent rules live in [GEMINI.md](GEMINI.md) and `.agents/rules/` (`architecture.md`, `security-and-secrets.md`, `ui-language.md`, `github-safety.md`). Domain workflows live in `.agents/skills/`.

---

## License

Licensed under the [MIT License](LICENSE).
