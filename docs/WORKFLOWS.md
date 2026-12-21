# Application Workflows — Creator Studio

## 1. End-to-End Creator Journey

```mermaid
flowchart LR
    A["1. Select MP4 Video<br/>(Drag/Drop or File Picker)"] --> B["2. Validate & Inspect<br/>(MP4 Header + Browser + Optional FFprobe)"]
    B --> C["3. Save to Local Library<br/>(STORAGE_PATH + SQLite)"]
    C --> D["4. Generate Metadata (Phase 3)<br/>(Gemini BYOK)"]
    D --> E["5. Review, Edit & Thumbnail (Phase 4)"]
    E --> F["6. Publish or Schedule (Phases 5-6)<br/>(YouTube OAuth + Resumable Upload)"]
```

---

## 2. Phase 2 Implemented Workflow: Video Import, Inspection & Library

```mermaid
flowchart TD
    Start["Open Create Video or Video Library"] --> Pick["Select or Drop MP4 File"]
    Pick --> ClientCheck{"Valid .mp4, size <= MAX_VIDEO_SIZE_MB,<br/>and ISO-BMFF ftyp header?"}
    ClientCheck -->|"No"| ErrMsg["Show plain-language validation error"]
    ClientCheck -->|"Yes"| BrowserProbe["Instant local preview + HTML5 dimensions & duration"]
    BrowserProbe --> InspectAPI["POST /api/videos/inspect<br/>(FFprobe if installed, honest header_only fallback if missing)"]
    InspectAPI --> Script["Paste manual script or import .txt/.md/.srt/.vtt/.json"]
    Script --> Save["Click Save to Library -> POST /api/projects (multipart)"]
    Save --> DupCheck{"Duplicate SHA-256 checksum?"}
    DupCheck -->|"Yes"| DupDialog["409 DUPLICATE_VIDEO -> Open existing or import copy"]
    DupCheck -->|"No"| Persist["Write temp -> validate -> move to STORAGE_PATH/videos/<uuid>.mp4<br/>+ Atomic SQLite insert (projects, videos, scripts)"]
    Persist --> Library["Appears in /library, /drafts, and /library/[id] with Range preview"]
```

---

## 3. Planned Workflows (Phases 3–6)

- **Phase 3 (AI Metadata):** Context priority (1. Script, 2. User notes, 3. Video specs) -> Gemini structured JSON -> manual-edit protection + per-field regeneration.
- **Phase 4 (Thumbnails):** Manual JPG/PNG upload, validation (`<= 50 MiB`), preview, local asset storage under `STORAGE_PATH/assets/`, and `IMAGE_PROVIDER=none` initially.
- **Phase 5 (Google OAuth):** Server-side Authorization Code + PKCE + CSRF `state`, `AES-256-GCM` encrypted refresh tokens stored in SQLite `youtube_connections` (least-privilege `youtube.upload` + `youtube.readonly`).
- **Phase 6 (YouTube Publishing):** Explicit confirmation summary, Privacy (`Private` default) separate from Schedule (`publishAt`), resumable chunked `videos.insert`, processing poller, post-processing `thumbnails.set`, and safe thumbnail-only retry without duplicate videos.
