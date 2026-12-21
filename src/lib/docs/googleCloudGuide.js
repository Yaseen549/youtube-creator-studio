/**
 * Shared beginner-friendly Google Cloud & YouTube OAuth setup guide content.
 * Keeps the in-app visual guide (/integrations/youtube/setup) and docs/GOOGLE_CLOUD_SETUP.md synchronized.
 *
 * IMPORTANT: Never include real credentials, secrets, or .env.local contents here.
 */

export const YOUTUBE_CALLBACK_PATH = '/api/youtube/oauth/callback';
export const DEFAULT_LOCAL_CALLBACK_URI = `http://localhost:3000${YOUTUBE_CALLBACK_PATH}`;
export const DEFAULT_LOCAL_ORIGIN = 'http://localhost:3000';

export const KEY_GENERATION_COMMAND =
  'node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"';

export const OAUTH_SCOPES_BY_PHASE = [
  {
    phase: 'Phase 5 — Channel Connection (Active)',
    scope: 'https://www.googleapis.com/auth/youtube.readonly',
    purpose:
      'Reads your connected YouTube channel name, profile photo, description, video count, subscriber count, and playlists without changing anything on your channel.',
    activeNow: true,
  },
  {
    phase: 'Phase 6 — Video Publishing (Active)',
    scope: 'https://www.googleapis.com/auth/youtube.upload',
    purpose:
      'Allows uploading reviewed videos and attaching custom thumbnails after you explicitly confirm publishing settings.',
    activeNow: true,
  },
];

export const ENV_LOCAL_TEMPLATE = `# ============================================
# Creator Studio (.env.local) — Placeholders Only
# ============================================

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
DEFAULT_TIMEZONE=UTC`;

export const ENV_VARIABLE_CLASSIFICATIONS = [
  {
    name: 'APP_BASE_URL',
    category: 'Required',
    visibility: 'Public URL',
    description: 'Local or hosted origin where Creator Studio runs (default http://localhost:3000).',
  },
  {
    name: 'OWNER_ACCESS_PASSWORD',
    category: 'Recommended / Required for deployment',
    visibility: 'Private secret',
    description: 'Owner login password protecting your Creator Studio workspace.',
  },
  {
    name: 'OWNER_SESSION_SECRET',
    category: 'Required with password auth',
    visibility: 'Private secret',
    description: '64-character hex secret used to sign your HttpOnly login session cookie.',
  },
  {
    name: 'DATABASE_PATH',
    category: 'Required (has default)',
    visibility: 'Server path',
    description: 'Local SQLite database file path (default ./data/creator-studio.db).',
  },
  {
    name: 'STORAGE_PATH',
    category: 'Required (has default)',
    visibility: 'Server path',
    description: 'Local folder where imported videos and thumbnails are stored (default ./storage).',
  },
  {
    name: 'GOOGLE_CLIENT_ID',
    category: 'Required for Phase 5',
    visibility: 'App identifier',
    description: 'OAuth 2.0 Web Client ID created in Google Cloud Auth Clients.',
  },
  {
    name: 'GOOGLE_CLIENT_SECRET',
    category: 'Required for Phase 5',
    visibility: 'Private secret',
    description: 'OAuth 2.0 Web Client Secret kept strictly on the server.',
  },
  {
    name: 'GOOGLE_OAUTH_REDIRECT_URI',
    category: 'Required for Phase 5',
    visibility: 'Callback URL',
    description: 'Exact callback URL matching Google Cloud: http://localhost:3000/api/youtube/oauth/callback.',
  },
  {
    name: 'TOKEN_ENCRYPTION_KEY',
    category: 'Required for Phase 5',
    visibility: 'Private secret',
    description: '64-character hex AES-256-GCM key used to encrypt saved YouTube refresh tokens.',
  },
  {
    name: 'YOUTUBE_API_KEY',
    category: 'Optional',
    visibility: 'Private server key',
    description: 'Optional read-only key for public category lookups. Does not grant upload or private channel access.',
  },
  {
    name: 'GEMINI_API_KEY',
    category: 'Optional (Phase 3 AI)',
    visibility: 'Private secret',
    description: 'Required only when generating titles, descriptions, tags, and thumbnail ideas with AI.',
  },
  {
    name: 'MAX_VIDEO_SIZE_MB / FFPROBE_PATH / DEFAULT_TIMEZONE',
    category: 'Optional',
    visibility: 'Server preference',
    description: 'Controls max upload size (default 512 MB), custom ffprobe binary path, and default timezone.',
  },
  {
    name: 'YOUTUBE_UPLOAD_CHUNK_BYTES / IMAGE_PROVIDER',
    category: 'Future / Phase 6',
    visibility: 'Server preference',
    description: 'Resumable upload chunk size (default 8 MiB for Phase 6) and image generator mode (none).',
  },
];

export const GOOGLE_CLOUD_SETUP_STEPS = [
  {
    number: 1,
    id: 'create-project',
    title: 'Create a Google Cloud project',
    url: 'https://console.cloud.google.com/',
    urlLabel: 'Open Google Cloud Console',
    diagramType: 'project-selector',
    summary:
      'Create a dedicated Google Cloud container to hold your Creator Studio APIs and login credentials.',
    instructions: [
      'Sign in to Google Cloud Console at https://console.cloud.google.com/ using the Google account you want to manage the app with.',
      'Click the project selector dropdown in the top navigation bar (to the right of the Google Cloud logo).',
      'Click "New Project" in the top-right corner of the modal.',
      'Enter a recognizable project name such as "Creator Studio Local" (or your studio name) and click "Create".',
      'Wait a few seconds for creation to finish, then click "Select Project" or pick it from the project dropdown so it is the active project.',
    ],
  },
  {
    number: 2,
    id: 'enable-youtube-api',
    title: 'Enable YouTube Data API v3',
    url: 'https://console.cloud.google.com/apis/library/youtube.googleapis.com',
    urlLabel: 'Open YouTube Data API v3 Library',
    diagramType: 'enable-api',
    summary:
      'Turn on the official YouTube Data API v3 inside your new Google Cloud project so Creator Studio can talk to YouTube.',
    instructions: [
      'Make sure your newly created project is selected in the top bar.',
      'Open https://console.cloud.google.com/apis/library/youtube.googleapis.com directly, or search "YouTube Data API v3" in APIs & Services -> Library.',
      'Click the blue "Enable" button.',
      'Wait until the screen switches to the API overview page showing "API enabled" (with a Disable / Manage button instead of Enable).',
    ],
  },
  {
    number: 3,
    id: 'configure-google-auth',
    title: 'Configure Google Auth Platform',
    url: 'https://console.cloud.google.com/auth/overview',
    urlLabel: 'Open Google Auth Platform',
    diagramType: 'auth-platform',
    summary:
      'Set up the consent screen that Google displays when asking you to approve connecting your YouTube channel.',
    instructions: [
      'Open Google Auth Platform at https://console.cloud.google.com/auth/overview and click "Get started" if prompted.',
      'Under Branding / App Information, enter an Application name (for example, "Creator Studio") and choose your User support email.',
      'Under Audience, select "External" (required for personal Gmail and standard YouTube accounts; Internal is only for Google Workspace organizations).',
      'Enter your Developer contact email address and finish creating the configuration.',
      'In Audience -> Publishing status, keep the app in "Testing" mode for self-hosted personal use.',
      'Scroll to "Test users", click "+ Add users", add every Gmail/Google email address that owns or manages your YouTube channel, and save.',
    ],
  },
  {
    number: 4,
    id: 'configure-oauth-scopes',
    title: 'Configure OAuth permissions',
    url: 'https://console.cloud.google.com/auth/scopes',
    urlLabel: 'Open Google Auth Data Access (Scopes)',
    diagramType: 'oauth-scopes',
    summary:
      'Grant only minimal read-only YouTube access in Phase 5. Publishing permissions stay disabled until Phase 6.',
    instructions: [
      'Open Data Access (Scopes) at https://console.cloud.google.com/auth/scopes and click "Add or remove scopes".',
      'In Phase 5 (Channel connection), Creator Studio requests ONLY `https://www.googleapis.com/auth/youtube.readonly` so it can safely read your channel name, avatar, stats, and playlists.',
      'Do NOT enable or request `https://www.googleapis.com/auth/youtube.upload` during Phase 5 — upload permission is reserved for Phase 6 (Publishing Manager).',
      'Select `https://www.googleapis.com/auth/youtube.readonly`, click "Update", and click "Save".',
    ],
  },
  {
    number: 5,
    id: 'create-oauth-credentials',
    title: 'Create OAuth credentials',
    url: 'https://console.cloud.google.com/auth/clients',
    urlLabel: 'Open Google Auth Clients',
    diagramType: 'oauth-client',
    summary:
      'Create a Web application OAuth client and register Creator Studio’s exact callback URL.',
    instructions: [
      'Open Clients at https://console.cloud.google.com/auth/clients and click "+ Create client".',
      'For Application type, choose "Web application".',
      'Enter a name such as "Creator Studio Local Web Client".',
      'Under "Authorized JavaScript origins", click "+ Add URI" and enter `http://localhost:3000`.',
      'Under "Authorized redirect URIs", click "+ Add URI" and enter the exact Creator Studio callback URL: `http://localhost:3000/api/youtube/oauth/callback`.',
      'Click "Create". Copy both the **Client ID** and **Client Secret** shown in the modal (or click Download JSON locally — never commit that file) and keep them ready for `.env.local`.',
    ],
    copyValues: [
      { label: 'Authorized JavaScript origin', value: 'http://localhost:3000' },
      {
        label: 'Authorized redirect URI',
        value: 'http://localhost:3000/api/youtube/oauth/callback',
      },
    ],
  },
  {
    number: 6,
    id: 'create-youtube-api-key',
    title: 'Create YouTube API key (optional)',
    url: 'https://console.cloud.google.com/apis/credentials',
    urlLabel: 'Open APIs & Services Credentials',
    diagramType: 'api-key',
    summary:
      'Optionally create a restricted API key for public category lookups. Remember: an API key alone can never access private channels or upload videos.',
    instructions: [
      'Open https://console.cloud.google.com/apis/credentials, click "+ Create credentials", and select "API key".',
      'Give the key a clear name such as "Creator Studio YouTube Lookup Key".',
      'Under "API restrictions", choose "Restrict key" and select **YouTube Data API v3** only.',
      'Under "Application restrictions": for local development keep "None" (since Next.js calls Google from your local server IP, which changes on home ISPs) or restrict by server IP address in production; do NOT use HTTP referrer restrictions because this key stays strictly on the server.',
      'Save the key securely. Important: a YouTube API key only authorizes public read-only requests and NEVER authorizes private channel access or video uploads — OAuth 2.0 is required for those operations.',
    ],
  },
  {
    number: 7,
    id: 'generate-security-keys',
    title: 'Generate security keys',
    url: null,
    urlLabel: null,
    diagramType: 'terminal-keys',
    summary:
      'Generate two completely independent 64-character hex encryption and session secrets on your own machine.',
    instructions: [
      'Open a terminal in your project folder and run the Node.js command below **twice**.',
      'Copy the **first** generated 64-character value as `TOKEN_ENCRYPTION_KEY` (encrypts saved YouTube refresh tokens with AES-256-GCM).',
      'Copy the **second** generated 64-character value as `OWNER_SESSION_SECRET` (signs your workspace login cookie).',
      'Never reuse the same key for both variables, and never share or commit either key to Git.',
    ],
    copyValues: [
      {
        label: 'Generate 64-char hex key command',
        value: KEY_GENERATION_COMMAND,
      },
    ],
  },
  {
    number: 8,
    id: 'configure-env-local',
    title: 'Configure .env.local',
    url: null,
    urlLabel: null,
    diagramType: 'env-file',
    summary:
      'Place your credentials inside `.env.local` in the Creator Studio root folder (already gitignored).',
    instructions: [
      'Create or open `.env.local` in the Creator Studio root directory (copy `.env.example` if needed). Never write secrets into `.env.example` or commit `.env.local`.',
      'Fill in `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_OAUTH_REDIRECT_URI`, and `TOKEN_ENCRYPTION_KEY` alongside `APP_BASE_URL`, `OWNER_ACCESS_PASSWORD`, and `OWNER_SESSION_SECRET`.',
      'Keep optional variables (`YOUTUBE_API_KEY`, `GEMINI_API_KEY`, `FFPROBE_PATH`) empty or configured as needed, and keep `IMAGE_PROVIDER=none` initially.',
      'Restart Creator Studio (`npm run dev`) whenever you edit `.env.local` so the server picks up the updated environment variables.',
    ],
    copyValues: [
      {
        label: '.env.local template (placeholders only)',
        value: ENV_LOCAL_TEMPLATE,
      },
    ],
  },
  {
    number: 9,
    id: 'test-connection',
    title: 'Test the connection',
    url: null,
    urlLabel: null,
    diagramType: 'connect-flow',
    summary:
      'Verify everything end-to-end inside Creator Studio by connecting your channel on the Integrations page.',
    instructions: [
      'Start Creator Studio (`npm run dev`) and sign in with your owner password if configured.',
      'Open the **Integrations** page from the sidebar (`/integrations`).',
      'In the YouTube Account card, click **Connect YouTube**.',
      'Choose the Google account (and specific YouTube Brand Account / channel if you manage more than one) you added as a Test User in Step 3.',
      'Review the read-only YouTube permission prompt and approve access.',
      'Confirm you return to Integrations with a **Connected** status showing your channel avatar, channel name, channel ID, description, and video/subscriber counts.',
    ],
  },
  {
    number: 10,
    id: 'troubleshooting',
    title: 'Troubleshooting',
    url: null,
    urlLabel: null,
    diagramType: 'troubleshooting',
    summary:
      'Quick fixes for the most common Google Cloud and OAuth connection issues.',
    instructions: [
      'Use the checklist below whenever Google shows an error or Creator Studio reports a disconnected or expired channel.',
    ],
    troubleshootingItems: [
      {
        problem: 'Redirect URI mismatch (Error 400: redirect_uri_mismatch)',
        fix: 'Verify `GOOGLE_OAUTH_REDIRECT_URI` in `.env.local` exactly matches the entry under Authorized redirect URIs in Google Auth Clients: `http://localhost:3000/api/youtube/oauth/callback` (no trailing slash, matching `http` vs `https` and port).',
      },
      {
        problem: 'Access blocked / App has not completed Google verification',
        fix: 'While Publishing status is "Testing", click "Continue" only if your Google account is listed as a Test User. Otherwise go to Google Auth Platform -> Audience -> Test users and add your email.',
      },
      {
        problem: 'User not added as a test user (Error 403: access_denied)',
        fix: 'In Google Cloud Console -> Google Auth Platform -> Audience, add the exact Google email address you are signing in with under "Test users" and save.',
      },
      {
        problem: 'Invalid Client ID (Error 401: invalid_client)',
        fix: 'Re-copy the full Client ID ending in `.apps.googleusercontent.com` from Google Auth Clients into `GOOGLE_CLIENT_ID` without quotes or trailing spaces, then restart the server.',
      },
      {
        problem: 'Invalid Client Secret',
        fix: 'Verify `GOOGLE_CLIENT_SECRET` matches the active secret shown in Google Auth Clients (create a new client secret if revoked) and restart Creator Studio.',
      },
      {
        problem: 'API not enabled (403 YouTube Data API v3 has not been used)',
        fix: 'Make sure you enabled YouTube Data API v3 inside the **same** Google Cloud project that owns your OAuth client.',
      },
      {
        problem: 'Token encryption configuration missing or invalid',
        fix: 'Ensure `TOKEN_ENCRYPTION_KEY` in `.env.local` is a valid 64-character hex string (32 bytes) generated with `node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"`.',
      },
      {
        problem: 'Refresh token revoked or expired',
        fix: 'Google automatically expires Testing-mode refresh tokens after 7 days or when access is revoked in Google Account Security. Click **Reconnect YouTube** on the Integrations page to authorize again.',
      },
      {
        problem: 'Google returned no refresh token',
        fix: 'Open your Google Account permissions page, remove Creator Studio if an older authorization exists, and click **Connect YouTube** again (Creator Studio sends `access_type=offline` and `prompt=consent`).',
      },
      {
        problem: 'Incorrect Google account or YouTube channel selected',
        fix: 'Click **Disconnect** on the Integrations page, then click **Connect YouTube** and select the exact Google account or Brand channel you want connected.',
      },
    ],
  },
];

export const OFFICIAL_REFERENCE_LINKS = [
  {
    title: 'Google Cloud Documentation',
    url: 'https://cloud.google.com/docs',
  },
  {
    title: 'YouTube API: Server-Side Web Apps (OAuth 2.0)',
    url: 'https://developers.google.com/youtube/v3/guides/auth/server-side-web-apps',
  },
  {
    title: 'YouTube Data API v3 Getting Started',
    url: 'https://developers.google.com/youtube/v3/getting-started',
  },
  {
    title: 'Google Identity OAuth 2.0 Protocols',
    url: 'https://developers.google.com/identity/protocols/oauth2',
  },
];
