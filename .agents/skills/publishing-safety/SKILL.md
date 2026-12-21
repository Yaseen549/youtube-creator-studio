---
name: publishing-safety
description: >-
  Account protection, explicit confirmation, OAuth vs. API-key separation,
  duplicate prevention, and failure recovery rules for YouTube publishing. Read
  before implementing or modifying OAuth flows, upload jobs, thumbnail
  attachment, scheduling, or retries.
---

# Publishing Safety

Publishing to a live YouTube channel is externally visible and irreversible once viewers see it. Creator Studio must prioritize safety, accuracy, and recoverability above speed across every self-hosted instance.

## Mandatory Safety Rules

1. **No automatic public publishing:**
   - Default privacy on new projects must be **Private** — never **Public**.
   - Never trigger an upload or publish action automatically after metadata generation.
2. **OAuth vs. API Key Separation:**
   - All channel uploads (`videos.insert`), custom thumbnails (`thumbnails.set`), and private channel/playlist reads require server-side Google OAuth 2.0 (`youtube.upload` + `youtube.readonly` in v1).
   - Never treat `YOUTUBE_API_KEY` as upload or channel authorization.
3. **Explicit confirmation summary:**
   - Before starting an upload, require the creator to review and confirm a compact summary showing:
     - Selected video filename & duration
     - Connected YouTube channel name & handle
     - Final video title
     - Privacy setting (`Private`, `Unlisted`, or `Public`)
     - Scheduled publish date, time, and timezone (if scheduled)
     - Audience declaration (`Made for Kids` / `Not Made for Kids`)
4. **Accurate status reporting:**
   - Never mark a project as **Published** when an upload merely begins or finishes transferring bytes.
   - Track distinct lifecycle states: `Draft` -> `Ready` -> `Uploading` -> `Processing` -> `Published` (or `Failed` / `Cancelled`).
   - Only mark **Published** after the YouTube API confirms the video ID and upload/processing state.
5. **Duplicate prevention & safe retries:**
   - Persist an idempotency/job key and resumable upload session URI before/during upload.
   - If the video upload succeeds (`youtube_video_id` exists) and **thumbnail upload fails**, NEVER re-upload the video. Retry only `thumbnails.set`.
   - For YouTube Shorts, verify `processingDetails.processingStatus` has reached `succeeded` before calling `thumbnails.set` so custom thumbnails attach reliably.
   - If a network drop occurs during upload, resume from the last confirmed byte offset using the existing resumable session URI rather than creating a second video.
6. **BYOK Credential & Token Protection:**
   - Keep OAuth client secrets, encryption keys, and tokens strictly on the server.
   - Encrypt each self-hosted instance's refresh tokens with `AES-256-GCM` using `TOKEN_ENCRYPTION_KEY` stored outside the database, and support clean token revocation/disconnection.
   - Preserve user edits across failed publish attempts.
