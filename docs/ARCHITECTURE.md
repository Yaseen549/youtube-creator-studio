# System Architecture — Creator Studio

## 1. Architectural Overview

Creator Studio is a **self-hosted modular monolith** built on Next.js App Router (JavaScript). All persistence uses **local SQLite** (`node:sqlite`) and **local filesystem storage** (`STORAGE_PATH`), keeping external integrations strictly limited to optional Gemini AI (Phase 3) and Google OAuth / YouTube Data API v3 (Phases 5–6).

### Layer Responsibilities
1. **Presentation Layer (`src/app`, `src/components`)**
   - Responsive desktop-first creator workspace using React, Tailwind CSS, and Lucide React.
   - Instant client MP4 preview (`URL.createObjectURL`) for newly picked files and authenticated HTTP `Range` streaming (`/api/videos/[id]/stream`) for persisted videos.
2. **API Boundary Layer (`src/app/api/**`)**
   - Enforces `requireOwnerSession()` (`HttpOnly` HMAC-SHA256 cookie + same-origin CSRF origin validation).
   - Validates inputs with Zod and delegates strictly to domain services.
3. **Domain Service Layer (`src/services/**`)**
   - `storage/`: `storageService.js`, `videoStorage.js`, `assetStorage.js` (path-traversal guards, atomic temp-to-final moves, safe deletion).
   - `projects/`: `projectService.js` (transactional SQLite CRUD across `projects`, `videos`, `scripts`).
   - `videos/`: `videoService.js`, `ffprobeService.js` (streamed MP4 import + optional local `ffprobe` inspection).
   - `security/`: `session.js`, `encryption.js`, `rateLimit.js`, `redact.js`.
   - `ai/` *(Phase 3)* & `youtube/` *(Phases 5–6)*.
4. **Local Persistence Layer (`src/lib/db/**`)**
   - `database.js`, `initialize.js`, `migrations.js` using Node.js built-in `node:sqlite` (`DatabaseSync`, WAL mode, `PRAGMA foreign_keys = ON`, parameterized prepared statements, `BEGIN IMMEDIATE` transactions).

---

## 2. Architecture Diagram

```mermaid
flowchart TB
    subgraph Browser["Browser Client (React / Next.js App Router)"]
        UI["Creator Workspace UI<br/>(Dashboard, Create, Library, Video Detail, Drafts, History, Settings, Connections)"]
        Probe["Browser File API + HTML5 Video Probe<br/>(Instant Preview, Dimensions, Duration)"]
    end

    subgraph NextServer["Next.js Server (Route Handlers + Domain Services)"]
        Auth["Owner Session Cookie & Same-Origin CSRF Guard"]
        Routes["API Routes (/api/*)"]
        ProjectSvc["Project & Video Services"]
        StorageSvc["Local Filesystem Storage Service<br/>(STORAGE_PATH/videos, assets, temp)"]
        SQLiteLayer["SQLite Layer (node:sqlite)<br/>(DATABASE_PATH + Ordered Migrations)"]
        FFprobe["Optional Local FFprobe<br/>(Graceful Fallback When Missing)"]
        FutureServices["AI (Gemini) & YouTube OAuth/Upload Services<br/>(Phases 3, 5, 6)"]
    end

    subgraph LocalDisk["Local Server Persistence"]
        DBFile[("SQLite Database<br/>(./data/creator-studio.db)")]
        MediaDir[("Local Media Storage<br/>(./storage/videos & ./storage/assets)")]
    end

    subgraph External["Optional External APIs (BYOK)"]
        Gemini["Google Gemini API (Phase 3)"]
        YouTube["Google OAuth & YouTube Data API v3 (Phases 5-6)"]
    end

    UI --> Probe
    UI -->|"HTTPS JSON / Multipart / Range Stream"| Auth
    Auth --> Routes
    Routes --> ProjectSvc
    Routes --> FutureServices
    ProjectSvc --> SQLiteLayer
    ProjectSvc --> StorageSvc
    ProjectSvc --> FFprobe
    SQLiteLayer --> DBFile
    StorageSvc --> MediaDir
    FutureServices --> Gemini
    FutureServices --> YouTube
```

---

## 3. Folder Structure

```text
creator-studio/
├── .agents/
│   ├── rules/
│   │   ├── architecture.md
│   │   ├── github-safety.md
│   │   ├── security-and-secrets.md
│   │   └── ui-language.md
│   └── skills/
│       ├── ai-first-experience/SKILL.md
│       ├── creator-workflow/SKILL.md
│       ├── open-source-readiness/SKILL.md
│       ├── plain-language-product/SKILL.md
│       ├── premium-ui-ux/SKILL.md
│       └── publishing-safety/SKILL.md
├── docs/
├── src/
│   ├── app/
│   │   ├── api/
│   │   │   ├── auth/{login,logout,session}/route.js
│   │   │   ├── health/route.js
│   │   │   ├── integrations/status/route.js
│   │   │   ├── projects/route.js
│   │   │   ├── projects/[id]/route.js
│   │   │   ├── projects/[id]/script/route.js
│   │   │   ├── videos/inspect/route.js
│   │   │   └── videos/[id]/stream/route.js
│   │   ├── create/page.js
│   │   ├── drafts/page.js
│   │   ├── history/page.js
│   │   ├── integrations/page.js
│   │   ├── library/page.js
│   │   ├── library/[id]/page.js
│   │   ├── login/page.js
│   │   ├── page.js
│   │   └── settings/page.js
│   ├── components/
│   │   ├── auth/
│   │   ├── create/
│   │   ├── layout/
│   │   ├── projects/
│   │   ├── ui/
│   │   └── video/
│   ├── lib/
│   │   ├── constants.js
│   │   ├── env.js
│   │   ├── db/
│   │   │   ├── database.js
│   │   │   ├── initialize.js
│   │   │   └── migrations.js
│   │   ├── validation/
│   │   │   ├── scriptRules.js
│   │   │   └── videoRules.js
│   │   └── video/
│   │       └── clientProbe.js
│   └── services/
│       ├── projects/projectService.js
│       ├── security/{encryption,rateLimit,redact,session}.js
│       ├── storage/{assetStorage,storageService,videoStorage}.js
│       └── video/ffprobeService.js
├── tests/
├── data/                # Gitignored runtime SQLite DB location (DATABASE_PATH)
├── storage/             # Gitignored local media storage (STORAGE_PATH)
├── .env.example
├── .gitignore
├── GEMINI.md
└── README.md
```

---

## 4. Implemented API Routes (Phases 1–2)

| Route | Purpose |
|---|---|
| `GET /api/health` | Liveness and auth mode status |
| `POST /api/auth/login` / `POST /api/auth/logout` / `GET /api/auth/session` | Single-owner passcode auth, HMAC `HttpOnly` cookie, CSRF & rate limiting |
| `GET /api/integrations/status` | Live readiness for local storage, AI, and YouTube |
| `GET / POST /api/videos/inspect` | Checks FFprobe availability (`GET`), validates MP4 `ftyp` header & inspects video (`POST`) |
| `GET /api/videos/[id]/stream` | Owner-authenticated HTTP `Range` stream from `STORAGE_PATH/videos/` |
| `GET / POST /api/projects` | Search/filter/sort projects (`GET`); atomic MP4 storage + SQLite import (`POST`) |
| `GET / PATCH / DELETE /api/projects/[id]` | Load project details, update title/script or replace MP4, delete DB rows & local files |
| `POST /api/projects/[id]/script` | Parse `.txt`/`.md`/`.srt`/`.vtt`/`.json` or save manual script |
| `POST /api/ai/{analyze,generate,regenerate}` | Grounded AI content understanding, full metadata generation, and single-field refresh |
| `PATCH /api/projects/[id]/metadata` | Save manual metadata edits while tracking `edited_fields` |
| `POST /api/thumbnails` / `POST /api/thumbnails/generate` | Validate & store custom JPG/PNG thumbnails locally; honest `501` image abstraction when `IMAGE_PROVIDER=none` |
| `GET /api/assets/[id]/file` / `PATCH / DELETE /api/assets/[id]` | Serve/download stored assets, switch active thumbnail, and remove asset file + DB row |
