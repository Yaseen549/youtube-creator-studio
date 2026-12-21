# Google Cloud & YouTube OAuth Setup Guide

> **Synchronized with Creator Studio:** This beginner-friendly guide matches the interactive in-app guide at `/integrations/youtube/setup` (powered by `src/lib/docs/googleCloudGuide.js`) and the environment loader in `src/lib/env.js`.

Follow these steps to connect your own YouTube channel to your self-hosted Creator Studio instance (**Bring Your Own API Keys**).

---

## Step 1: Create a Google Cloud project

**Console URL:** [https://console.cloud.google.com/](https://console.cloud.google.com/)

1. Open Google Cloud Console and sign in with the Google account you want to manage the app configuration.
2. Click the **project selector dropdown** at the top of the screen (next to the Google Cloud logo).
3. Click **New Project** in the upper right of the project window.
4. Enter a clear project name such as `Creator Studio Local` and click **Create**.
5. Wait a few seconds for Google Cloud to finish creating it, then click **Select Project** (or select it from the top dropdown) so it becomes your active project.

---

## Step 2: Enable YouTube Data API v3

**API Library URL:** [https://console.cloud.google.com/apis/library/youtube.googleapis.com](https://console.cloud.google.com/apis/library/youtube.googleapis.com)

1. Confirm your new project is selected in the top bar.
2. Open the YouTube Data API v3 library page linked above (or open **APIs & Services -> Library** and search for `YouTube Data API v3`).
3. Click the blue **Enable** button.
4. Verify activation: the page will transition to the **API/Service Details** screen showing metrics and a **Disable API** / **Manage** button instead of **Enable**.

---

## Step 3: Configure Google Auth Platform

**Auth Platform URL:** [https://console.cloud.google.com/auth/overview](https://console.cloud.google.com/auth/overview)

1. Open Google Auth Platform and click **Get started** if this is a brand-new project.
2. **Branding:**
   - **App name:** `Creator Studio` (or your preferred studio name)
   - **User support email:** your Google email address
   - **Developer contact information:** your email address
3. **Audience:**
   - Choose **External** (required for personal Gmail / standard YouTube channels; **Internal** only works inside paid Google Workspace organizations).
   - Keep **Publishing status** set to **Testing** for private self-hosted usage.
4. **Add Test Users:**
   - Under **Audience -> Test users**, click **+ Add users**.
   - Enter the exact Gmail / Google email address that owns or manages your YouTube channel, then click **Save**.

---

## Step 4: Configure OAuth permissions

**Data Access (Scopes) URL:** [https://console.cloud.google.com/auth/scopes](https://console.cloud.google.com/auth/scopes)

Creator Studio separates read-only channel connection (Phase 5) from video publishing (Phase 6):

| Phase | Scope | What it allows & when it is requested |
|---|---|---|
| **Phase 5 — Channel connection** | `https://www.googleapis.com/auth/youtube.readonly` | **Active.** Reads your connected channel name, avatar, description, video count, subscriber count, and playlists without modifying your channel. |
| **Phase 6 — Video publishing** | `https://www.googleapis.com/auth/youtube.upload` | **Active.** Uploads reviewed videos and attaches custom thumbnails after you explicitly confirm publishing settings. |

1. Open **Google Auth Platform -> Data Access** (`https://console.cloud.google.com/auth/scopes`).
2. Click **Add or remove scopes**.
3. Select `https://www.googleapis.com/auth/youtube.readonly`. Do **not** request `youtube.upload` during Phase 5.
4. Click **Update**, then **Save**.

---

## Step 5: Create OAuth credentials

**Clients URL:** [https://console.cloud.google.com/auth/clients](https://console.cloud.google.com/auth/clients)

1. Open **Google Auth Platform -> Clients** and click **+ Create client**.
2. Set **Application type** to **Web application**.
3. Give it a name such as `Creator Studio Local Web Client`.
4. Under **Authorized JavaScript origins**, click **+ Add URI** and enter:
   ```text
   http://localhost:3000
   ```
5. Under **Authorized redirect URIs**, click **+ Add URI** and enter the exact Creator Studio callback route:
   ```text
   http://localhost:3000/api/youtube/oauth/callback
   ```
6. Click **Create**.
7. Copy the generated **Client ID** and **Client Secret** and keep them ready for Step 8 (`.env.local`). Never share or commit the Client Secret or any downloaded Google OAuth JSON file to Git.

---

## Step 6: Create YouTube API key *(Optional)*

**Credentials URL:** [https://console.cloud.google.com/apis/credentials](https://console.cloud.google.com/apis/credentials)

> **Important Security Note:** A YouTube API key **never** grants permission to read private channel data or upload videos. Google OAuth 2.0 (Step 5) is always required for connecting channels and publishing videos.

1. Open **APIs & Services -> Credentials**, click **+ Create credentials**, and pick **API key**.
2. Name the key (for example, `Creator Studio YouTube Lookup Key`).
3. Under **API restrictions**, select **Restrict key** and allow only **YouTube Data API v3**.
4. Under **Application restrictions**:
   - Keep **None** during local development (home internet IPs change frequently, and server-side requests do not send browser HTTP referrers).
   - If self-hosting on a fixed-IP VPS later, you can restrict by **IP addresses** using your server's IP. Do **not** use HTTP referrer restrictions since Creator Studio never calls YouTube from browser JavaScript.
5. Click **Save** and keep the key server-side in `.env.local` if needed.

---

## Step 7: Generate security keys

Run this Node.js command **twice** in your terminal to create two independent 64-character hexadecimal secrets (`32` random bytes each):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

1. **First output -> `TOKEN_ENCRYPTION_KEY`** (used with AES-256-GCM to encrypt saved YouTube refresh tokens inside SQLite).
2. **Second output -> `OWNER_SESSION_SECRET`** (used to HMAC-sign your owner workspace session cookie).

- Never reuse the same string for both keys.
- Never share, screenshot, or commit either value to Git.

---

## Step 8: Configure `.env.local`

Create or update `.env.local` in the Creator Studio root directory (already listed in `.gitignore`). Replace the placeholder values below with your own credentials — **never put real secrets inside `.env.example` or documentation**:

```env
# Core Application (Required for local & network use)
APP_BASE_URL=http://localhost:3000
STUDIO_NAME=Creator Studio
OWNER_ACCESS_PASSWORD=choose-a-strong-owner-password
OWNER_SESSION_SECRET=paste-second-64-char-hex-key-from-step-7
DATABASE_PATH=./data/creator-studio.db
STORAGE_PATH=./storage

# YouTube Channel Connection (Required for Phase 5 OAuth)
GOOGLE_CLIENT_ID=your-google-client-id.apps.googleusercontent.com
GOOGLE_CLIENT_SECRET=your-google-client-secret
GOOGLE_OAUTH_REDIRECT_URI=http://localhost:3000/api/youtube/oauth/callback
TOKEN_ENCRYPTION_KEY=paste-first-64-char-hex-key-from-step-7

# Optional YouTube Public Lookup Key (Read-only, never authorizes uploads)
YOUTUBE_API_KEY=

# Optional AI Assistant (Phase 3 - Metadata Generation)
AI_PROVIDER=gemini
GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash

# Optional Thumbnail Generator (Phase 4 - Disabled initially)
IMAGE_PROVIDER=none

# Optional Studio Preferences
MAX_VIDEO_SIZE_MB=512
YOUTUBE_UPLOAD_CHUNK_BYTES=8388608
FFPROBE_PATH=
DEFAULT_TIMEZONE=UTC
```

### Variable Reference (`src/lib/env.js`)

| Variable | Category | Notes |
|---|---|---|
| `APP_BASE_URL` | Required | App origin (`http://localhost:3000` locally) |
| `OWNER_ACCESS_PASSWORD` | Recommended / Required in prod | Password protecting workspace login |
| `OWNER_SESSION_SECRET` | Required when password set | Second 64-char hex secret from Step 7 |
| `DATABASE_PATH` | Required (defaulted) | SQLite database path (`./data/creator-studio.db`) |
| `STORAGE_PATH` | Required (defaulted) | Local media storage directory (`./storage`) |
| `GOOGLE_CLIENT_ID` | Required (Phase 5) | Public OAuth Web Client ID |
| `GOOGLE_CLIENT_SECRET` | Required (Phase 5) | Private OAuth Web Client Secret (server-only) |
| `GOOGLE_OAUTH_REDIRECT_URI` | Required (Phase 5) | Exact callback `http://localhost:3000/api/youtube/oauth/callback` |
| `TOKEN_ENCRYPTION_KEY` | Required (Phase 5) | First 64-char hex secret from Step 7 |
| `YOUTUBE_API_KEY` | Optional | Public category lookup only (no channel/upload auth) |
| `GEMINI_API_KEY` | Optional (Phase 3) | Required only for AI metadata generation |
| `MAX_VIDEO_SIZE_MB`, `FFPROBE_PATH`, `DEFAULT_TIMEZONE` | Optional | Local limits, optional ffprobe path, default timezone |
| `YOUTUBE_UPLOAD_CHUNK_BYTES`, `IMAGE_PROVIDER` | Future / Phase 6 | Resumable upload chunk size & image generation (`none`) |

Restart the development server (`npm run dev`) after saving `.env.local`.

---

## Step 9: Test the connection

1. Start Creator Studio (`npm run dev`) and log in if an owner password is set.
2. Click **Integrations** in the sidebar (`/integrations`).
3. Click **Connect YouTube**.
4. Choose the Google account (and Brand channel, if applicable) added as a Test User in Step 3.
5. Review the requested read-only YouTube permission (`youtube.readonly`) and click **Allow** / **Continue**.
6. Creator Studio redirects back to **Integrations** showing **Connected**, your channel avatar, channel name, channel ID, description, and subscriber/video counts.

---

## Step 10: Troubleshooting

1. **Redirect URI mismatch (`redirect_uri_mismatch`)** — Check that `GOOGLE_OAUTH_REDIRECT_URI` in `.env.local` is identical character-for-character to Google Auth Clients (`http://localhost:3000/api/youtube/oauth/callback`, no trailing slash).
2. **Access blocked or app not verified** — While Publishing status is **Testing**, ensure you sign in with a Google account listed under **Test users** (see Step 3) and click **Continue** on the testing notice screen.
3. **User not added as a test user (`Error 403: access_denied`)** — Add the exact Google account email under **Google Auth Platform -> Audience -> Test users** and save.
4. **Invalid Client ID (`Error 401: invalid_client`)** — Re-copy the full Client ID ending in `.apps.googleusercontent.com` into `.env.local` without quotes or extra whitespace, then restart `npm run dev`.
5. **Invalid Client Secret** — Copy the active Client Secret from **Google Auth Platform -> Clients** into `GOOGLE_CLIENT_SECRET` (or generate a new secret if revoked) and restart.
6. **API not enabled (`YouTube Data API v3 has not been used`)** — Confirm **YouTube Data API v3** is enabled inside the **same** Google Cloud project that owns your OAuth Client ID.
7. **Token encryption configuration missing** — Confirm `TOKEN_ENCRYPTION_KEY` in `.env.local` is a valid 64-character hexadecimal string from Step 7.
8. **Refresh token revoked or expired** — Google expires **Testing**-mode refresh tokens after 7 days, or immediately if revoked in Google Account Security. Click **Reconnect YouTube** on `/integrations` to authorize again.
9. **Google did not return a refresh token** — Remove Creator Studio from [Google Account Third-party connections](https://myaccount.google.com/permissions) if previously granted, then click **Connect YouTube** again.
10. **Incorrect Google account or YouTube channel selected** — Click **Disconnect** on `/integrations`, then click **Connect YouTube** and select the intended Google account or Brand channel.

---

## Official Google & YouTube References

- [Google Cloud Documentation](https://cloud.google.com/docs)
- [YouTube API: OAuth 2.0 for Server-Side Web Apps](https://developers.google.com/youtube/v3/guides/auth/server-side-web-apps)
- [YouTube Data API v3 Getting Started](https://developers.google.com/youtube/v3/getting-started)
- [Google Identity OAuth 2.0 Protocols](https://developers.google.com/identity/protocols/oauth2)
