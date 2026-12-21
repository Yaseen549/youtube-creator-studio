# Google OAuth 2.0 Setup & Verification Plan — Creator Studio

## 1. OAuth Flow Architecture

Creator Studio implements the **OAuth 2.0 Authorization Code Flow for Web Server Applications** with **PKCE (`S256`)** and a cryptographic **CSRF `state`** token stored in an `HttpOnly`, `SameSite=Lax`, `Secure` cookie.

- Authorization code exchange happens **exclusively on the server** (`GET /api/youtube/oauth/callback`).
- `access_token` is held transiently in server memory/request scope and refreshed via the encrypted `refresh_token`.
- `refresh_token` is encrypted using **AES-256-GCM** before storage in `youtube_connections` and is **never** sent to the browser.

---

## 2. OAuth Scopes (Least Privilege)

| Scope | Used For | Classification |
|---|---|---|
| `https://www.googleapis.com/auth/youtube.upload` | `videos.insert` and `thumbnails.set` | `[Required]` |
| `https://www.googleapis.com/auth/youtube.readonly` | `channels.list` (channel name, ID, avatar), `playlists.list`, `videos.list` (`processingDetails`) | `[Required]` |
| `https://www.googleapis.com/auth/youtube.force-ssl` | Only if enabling automatic `playlistItems.insert` | `[Optional]` (incremental scope) |

We do **not** request `https://www.googleapis.com/auth/youtube` (full account admin) unless explicitly needed for an optional feature approved by the owner.

---

## 3. Authorized Redirect URIs

Register both local and production callback URLs in **Google Cloud Console → APIs & Services → Credentials → OAuth 2.0 Client ID (Web application)**:

- Local development: `http://localhost:3000/api/youtube/oauth/callback`
- Production (Vercel): `https://<your-production-domain>/api/youtube/oauth/callback`

Never use wildcards or client-side implicit hash fragments.

---

## 4. Consent Screen Status, Token Expiry & Verification Policy

### Crucial Policy Facts (Verified)
1. **Testing Mode 7-Day Expiration:**
   When a Google Cloud OAuth consent screen has User Type **External** and Publishing Status **Testing**, refresh tokens for sensitive/restricted scopes (such as YouTube Data API scopes) **automatically expire every 7 days**.
2. **"In Production" Without Full Verification (Single-Owner / <= 100 Users):**
   Switching the consent screen from **Testing** to **In Production** removes the 7-day refresh token expiration once you re-authorize. For personal/single-owner usage (under the 100-user unverified cap), Google allows skipping full verification—you will see an *"App isn't verified"* screen once during connection and can proceed via **Advanced → Go to Creator Studio**.
3. **Full OAuth Verification + YouTube API Audit (Required Before SaaS):**
   - **OAuth App Verification** (Google Trust & Safety): Required before opening to general external users (> 100 users) and to remove the unverified warning screen.
   - **YouTube API Compliance Audit** (separate YouTube API Services form): Required before commercial multi-tenant SaaS launch or requesting higher API quotas.
4. **Private-Only Restriction Update:**
   Google previously locked `videos.insert` uploads from unaudited projects to `private` only; that historical restriction has been lifted for default quota usage (`public`/`unlisted`/`private` work), though compliance with YouTube API Terms of Service remains mandatory.

---

## 5. Disconnect & Reauthorization

- **Disconnect (`POST /api/youtube/oauth/disconnect`):** Calls Google's revocation endpoint (`https://oauth2.googleapis.com/revoke?token=...`) for the decrypted refresh token, clears the encrypted token columns in `youtube_connections`, and sets `status = 'revoked'`.
- **Reauthorize:** If Google returns `invalid_grant` (revoked password, expired testing token, or changed permissions), Creator Studio marks `youtube_connections.status = 'expired'`, stops publish attempts before uploading, and prompts the creator with a **Reconnect YouTube Account** action (`prompt=consent&access_type=offline`).
