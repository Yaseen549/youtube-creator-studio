# Deployment & Self-Hosting Guide — Creator Studio

## 1. Runtime Architecture

Creator Studio is built for **persistent Node.js self-hosting** (local workstation, home server, VPS, or persistent-volume container) using:
- **SQLite** (`DATABASE_PATH=./data/creator-studio.db`)
- **Local filesystem storage** (`STORAGE_PATH=./storage`)

> **Note on Ephemeral Serverless Hosts:** Platforms without persistent local disks (such as standard serverless functions) reset local SQLite and `STORAGE_PATH` files between invocations. Self-host on a local machine, VPS, or container with persistent volumes mounted at `/app/data` and `/app/storage`.

---

## 2. Setup Checklist

1. **Install & Boot Locally (Phases 1–2):**
   - `npm install`
   - Copy `.env.example` to `.env.local` (defaults `DATABASE_PATH=./data/creator-studio.db`, `STORAGE_PATH=./storage`).
   - Run `npm run dev` — SQLite and storage directories initialize automatically on first access.
2. **Expose on Network / Production:**
   - Set `OWNER_ACCESS_PASSWORD` and a 64-char hex `OWNER_SESSION_SECRET` (production fails closed without them).
   - Serve behind HTTPS reverse proxy (Caddy/Nginx/Cloudflare Tunnel) so `Secure` cookies and Google OAuth redirects work properly.
3. **Optional FFprobe:**
   - Install FFmpeg/FFprobe on your host or set `FFPROBE_PATH` for server-side codec, FPS, and bitrate extraction. Without it, Creator Studio still validates MP4 containers and extracts resolution/duration via browser inspection.
4. **Enable AI & YouTube (Phases 3, 5, 6):**
   - Add `GEMINI_API_KEY` for AI metadata generation.
   - Add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`, and `TOKEN_ENCRYPTION_KEY` for YouTube channel connection and publishing.
