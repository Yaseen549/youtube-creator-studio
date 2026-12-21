# YouTube Data API v3 Setup & Technical Reference

This document records verified official YouTube Data API v3 specifications, quota rules, Shorts behavior, and integration constraints that govern Phase 5 & Phase 6.

---

## 1. Google Cloud Project & API Activation

1. Create a Google Cloud Project in Google Cloud Console.
2. Enable **YouTube Data API v3** (`youtube.googleapis.com`).
3. Configure the **OAuth Consent Screen** (see [Google OAuth Setup](GOOGLE_OAUTH_SETUP.md)).
4. **Important:** An API key alone **cannot** upload videos, read private channel playlists, or set custom thumbnails. All channel actions require **OAuth 2.0 user authorization**.

---

## 2. Verified API Endpoints Used by Creator Studio

| Operation | Endpoint / Method | Required OAuth Scope(s) | Quota Cost |
|---|---|---|---|
| **Channel Profile** | `channels.list` (`part=snippet,contentDetails`, `mine=true`) | `youtube.readonly` | 1 unit (general pool) |
| **List Playlists** | `playlists.list` (`part=snippet,contentDetails`, `mine=true`) | `youtube.readonly` | 1 unit (general pool) |
| **Video Categories** | `videoCategories.list` (`part=snippet`, `regionCode=...`) | API Key or `youtube.readonly` | 1 unit (general pool) |
| **Upload Video** | `videos.insert` (`uploadType=resumable`, `part=snippet,status`) | `youtube.upload` | **1 unit** in dedicated `videos.insert` bucket (**100 calls/day** default) |
| **Check Processing** | `videos.list` (`part=status,processingDetails`, `id=...`) | `youtube.readonly` | 1 unit (general pool) |
| **Upload Thumbnail** | `thumbnails.set` (`videoId=...`) | `youtube.upload` (or `youtube` / `youtube.force-ssl`) | **50 units** (general 10,000/day pool) |
| **Add to Playlist** `[Optional]` | `playlistItems.insert` (`part=snippet`) | `youtube` or `youtube.force-ssl` (NOT `youtube.upload`) | 50 units (general pool) |

---

## 3. Quota Architecture & Limits

- **Dedicated `videos.insert` Bucket:** Default **100 upload calls per day** (1 unit per `videos.insert` call). Note that previously `videos.insert` cost 1,600 units from the shared 10,000-unit pool; Google isolated `videos.insert` and `search.list` into dedicated 100-call/day buckets.
- **General Quota Pool:** Default **10,000 units per day** for reads, `thumbnails.set` (50 units), and `playlistItems.insert` (50 units).
- **Quota Exhaustion Handling:** Surface `quotaExceeded` errors clearly in plain language (*"Daily publishing limit reached"*) and preserve the draft/ready state so the creator can publish once quota resets (midnight Pacific Time).

---

## 4. Resumable Upload Protocol (`videos.insert`)

1. **Initiate Session:** `POST https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status` with headers:
   - `Authorization: Bearer <access_token>`
   - `Content-Type: application/json; charset=UTF-8`
   - `X-Upload-Content-Type: video/mp4`
   - `X-Upload-Content-Length: <total_bytes>`
2. **Persist Session URI:** Save the returned `Location` header into `publishing_jobs.resumable_session_uri`.
3. **Stream Chunks:** Send sequential `PUT` requests with `Content-Range: bytes <start>-<end>/<total>` (e.g., 4 MB chunks aligned to 256 KiB multiples as required by Google resumable uploads). Expect `308 Resume Incomplete` until the final chunk returns `200 OK` / `201 Created` with the `Video` resource JSON (`id`).
4. **Recover Interrupted Uploads:** Send `PUT <session_uri>` with `Content-Length: 0` and `Content-Range: bytes */<total>` to query the exact last byte received (`Range: bytes=0-<last>`), then resume from `<last + 1>`.

---

## 5. YouTube Shorts, Thumbnails & Scheduling Rules

### Shorts Classification
- There is **no separate Shorts endpoint**. Shorts use `videos.insert`.
- YouTube classifies a video as a Short when it is **vertical (`9:16`) or square (`1:1`)** and **<= 3 minutes (180 seconds)** long. Including `#Shorts` in the title or description assists Shorts feed routing.

### Custom Thumbnails (`thumbnails.set`)
- **Format & Size:** `image/jpeg` or `image/png`, min 4 bytes, max **50 MiB** (max **2 MiB** for Movies category).
- **Channel Requirement:** The YouTube channel must have **Intermediate Features (phone verification)** enabled in YouTube Studio to accept custom thumbnails via API.
- **Shorts Sequencing Rule:** For Shorts (and reliably for all videos), **`thumbnails.set` MUST run AFTER `videos.list` confirms `processingDetails.processingStatus === 'succeeded'`**. Calling `thumbnails.set` too early can cause the custom thumbnail to fail to attach.
- **Empty Body Rule:** `thumbnails.set` sends raw image binary only (no JSON metadata body).

### Scheduling (`status.publishAt`)
- Set `status.privacyStatus = "private"` AND `status.publishAt = "<ISO-8601-UTC>"` (e.g., `2026-12-25T14:30:00Z`).
- Setting `publishAt` alongside `public` or `unlisted` returns an API validation error.
- Standard `videos.insert` scheduling does not expose YouTube Studio's Premiere countdown configuration.

### Known API Limitations
- **Pinned Comments:** YouTube Data API v3 does **not** provide a property or endpoint parameter to pin a comment (`commentThreads.insert` posts a normal comment only and requires `youtube.force-ssl`). Creator Studio generates a copy-ready **Suggested Pinned Comment** and provides a direct link to the published video in YouTube Studio.
- **Playlist Assignment Scope Trade-Off:** `youtube.upload` + `youtube.readonly` cannot call `playlistItems.insert`. Creator Studio uses least-privilege (`youtube.upload`, `youtube.readonly`) by default, with optional incremental consent for `youtube.force-ssl` if automatic playlist insertion is enabled (`[Optional]`).
