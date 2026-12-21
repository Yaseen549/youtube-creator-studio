# Database Schema — Creator Studio (SQLite)

Creator Studio uses **SQLite** via Node.js built-in `node:sqlite` (`DatabaseSync`) stored at `DATABASE_PATH` (default `./data/creator-studio.db`) outside `src/`, with `PRAGMA journal_mode = WAL` and `PRAGMA foreign_keys = ON`.

> **Source of Truth:** Ordered schema migrations live in [`src/lib/db/migrations.js`](../src/lib/db/migrations.js) and execute automatically via [`src/lib/db/initialize.js`](../src/lib/db/initialize.js), recorded in `schema_migrations`.

---

## 1. Entity Relationship Diagram

```mermaid
erDiagram
    projects ||--o| videos : "has imported video"
    projects ||--o| scripts : "has script"
    projects ||--o| video_metadata : "has editable metadata"
    projects ||--o{ assets : "has thumbnails & assets"
    projects ||--o{ publishing_jobs : "queues publish jobs"
    youtube_connections ||--o{ publishing_jobs : "publishes via channel"
    publishing_jobs ||--o| publishing_history : "records outcome"
    projects ||--o{ publishing_history : "tracks history"

    projects {
        TEXT id PK
        TEXT title
        TEXT status
        TEXT video_format
        TEXT user_context
        TEXT ai_analysis
        TEXT created_at
        TEXT updated_at
    }

    videos {
        TEXT id PK
        TEXT project_id FK
        TEXT original_filename
        TEXT stored_filename
        TEXT storage_path
        TEXT mime_type
        INTEGER file_size_bytes
        REAL duration_seconds
        INTEGER width
        INTEGER height
        REAL fps
        TEXT aspect_ratio
        TEXT video_codec
        TEXT audio_codec
        INTEGER bitrate_bps
        TEXT inspection_source
        TEXT inspection_details
        TEXT sha256_checksum
        INTEGER is_valid
        TEXT validation_errors
        TEXT created_at
        TEXT updated_at
    }

    scripts {
        TEXT id PK
        TEXT project_id FK
        TEXT content
        TEXT source
        TEXT source_filename
        TEXT created_at
        TEXT updated_at
    }

    video_metadata {
        TEXT id PK
        TEXT project_id FK
        TEXT selected_title
        TEXT title_options
        TEXT short_description
        TEXT long_description
        TEXT hashtags
        TEXT search_tags
        TEXT category_id
        TEXT category_name
        TEXT suggested_playlist_id
        TEXT suggested_playlist_name
        TEXT thumbnail_text
        TEXT thumbnail_concept
        TEXT pinned_comment
        TEXT chapters
        INTEGER made_for_kids
        TEXT edited_fields
        TEXT ai_provider
        TEXT ai_model
        TEXT created_at
        TEXT updated_at
    }

    assets {
        TEXT id PK
        TEXT project_id FK
        TEXT asset_type
        TEXT source_type
        TEXT original_filename
        TEXT stored_filename
        TEXT storage_path
        TEXT mime_type
        INTEGER file_size_bytes
        INTEGER width
        INTEGER height
        INTEGER is_valid
        INTEGER is_active
        TEXT validation_errors
        TEXT created_at
        TEXT updated_at
    }

    youtube_connections {
        TEXT id PK
        TEXT google_subject_id
        TEXT channel_id UK
        TEXT channel_title
        TEXT channel_handle
        TEXT channel_avatar_url
        TEXT channel_description
        INTEGER subscriber_count
        INTEGER video_count
        INTEGER hidden_subscriber_count
        TEXT granted_scopes
        TEXT encrypted_refresh_token
        TEXT encryption_iv
        TEXT encryption_tag
        INTEGER key_version
        TEXT status
        TEXT last_error_message
        TEXT last_verified_at
        TEXT created_at
        TEXT updated_at
    }

    publishing_jobs {
        TEXT id PK
        TEXT project_id FK
        INTEGER is_direct
        TEXT temp_session_id
        TEXT source_filename
        TEXT source_mime_type
        TEXT temp_storage_path
        TEXT temp_thumbnail_path
        TEXT temp_thumbnail_mime
        TEXT youtube_connection_id FK
        TEXT idempotency_key UK
        TEXT status
        TEXT privacy_status
        INTEGER made_for_kids
        TEXT scheduled_publish_at
        TEXT scheduled_timezone
        TEXT playlist_id
        TEXT thumbnail_asset_id FK
        TEXT publish_title
        TEXT publish_description
        TEXT publish_tags
        TEXT publish_category_id
        TEXT resumable_session_uri
        INTEGER bytes_uploaded
        INTEGER total_bytes
        TEXT youtube_video_id
        TEXT processing_status
        TEXT thumbnail_status
        TEXT last_error_code
        TEXT last_error_message
        INTEGER attempt_count
        TEXT completed_at
        TEXT created_at
        TEXT updated_at
    }

    publishing_history {
        TEXT id PK
        TEXT project_id FK
        INTEGER is_direct
        TEXT video_id FK
        TEXT publishing_job_id FK
        TEXT video_title
        TEXT source_filename
        TEXT thumbnail_snapshot_path
        TEXT youtube_video_id
        TEXT youtube_url
        TEXT privacy_status
        TEXT upload_status
        TEXT thumbnail_status
        INTEGER bytes_uploaded
        INTEGER total_bytes
        TEXT scheduled_publish_at
        TEXT published_at
        TEXT completed_at
        TEXT error_details
        TEXT created_at
        TEXT updated_at
    }

    application_settings {
        INTEGER id PK
        TEXT default_privacy
        INTEGER default_made_for_kids
        TEXT default_timezone
        TEXT default_category_id
        TEXT ai_provider
        TEXT ai_model
        TEXT image_provider
        TEXT preferences
        TEXT created_at
        TEXT updated_at
    }
```

---

## 2. Tables & Key Constraints

1. **`schema_migrations`**: `version` (PK), `name`, `applied_at` — tracks applied SQLite migrations.
2. **`projects`**: `id` (PK), `title` (`length(trim(title)) > 0`), `status` (`Draft|Ready|Uploading|Processing|Published|Failed|Cancelled`), `video_format` (`shorts|standard|square`), `user_context`, `ai_analysis`, `created_at`, `updated_at`.
3. **`videos`**: `id` (PK), `project_id` (UNIQUE FK -> `projects.id` ON DELETE CASCADE), `original_filename`, `stored_filename`, `storage_path`, `mime_type`, `file_size_bytes` (`> 0`), `duration_seconds` (`>= 0`), `width`, `height`, `fps`, `aspect_ratio`, `video_codec`, `audio_codec`, `bitrate_bps`, `inspection_source` (`ffprobe|browser|hybrid|none`), `inspection_details` (JSON), `sha256_checksum`, `is_valid` (`0|1`), `validation_errors` (JSON).
4. **`scripts`**: `id` (PK), `project_id` (UNIQUE FK -> `projects.id` ON DELETE CASCADE), `content`, `source` (`manual|file|none`), `source_filename`.
5. **`video_metadata`**: `id` (PK), `project_id` (UNIQUE FK -> `projects.id` ON DELETE CASCADE), `selected_title`, `title_options` (JSON), `short_description`, `long_description`, `hashtags` (JSON), `search_tags` (JSON), `category_id`, `category_name`, `suggested_playlist_id`, `suggested_playlist_name`, `thumbnail_text`, `thumbnail_concept`, `pinned_comment`, `chapters` (JSON), `made_for_kids` (`0|1`), `edited_fields` (JSON), `ai_provider`, `ai_model`.
6. **`assets`**: `id` (PK), `project_id` (FK -> `projects.id` ON DELETE CASCADE), `asset_type` (`thumbnail|generated_image|other`), `source_type` (`uploaded|ai_generated`), `original_filename`, `stored_filename`, `storage_path`, `mime_type` (`image/jpeg|image/png|image/webp`), `file_size_bytes` (`<= 52428800`), `width`, `height`, `is_valid`, `is_active`, `validation_errors`.
7. **`youtube_connections`**: `id` (PK), `google_subject_id`, `channel_id` (UNIQUE), `channel_title`, `channel_handle`, `channel_avatar_url`, `channel_description`, `subscriber_count`, `video_count`, `hidden_subscriber_count` (`0|1`), `granted_scopes` (JSON), `encrypted_refresh_token`, `encryption_iv`, `encryption_tag`, `key_version`, `status` (`connected|expired|revoked|error`), `last_error_message`, `last_verified_at`. `CHECK` enforces encrypted token columns are non-null when `status = 'connected'`.
8. **`publishing_jobs`**: `id` (PK), `project_id` (nullable FK -> `projects.id` ON DELETE SET NULL), `is_direct` (`0|1`), `temp_session_id`, `source_filename`, `source_mime_type`, `temp_storage_path`, `temp_thumbnail_path`, `temp_thumbnail_mime`, `youtube_connection_id` (FK `ON DELETE RESTRICT`), `idempotency_key` (UNIQUE), `status`, `privacy_status`, `made_for_kids`, `scheduled_publish_at` (`CHECK` requires `privacy_status = 'private'` when set), `scheduled_timezone`, `playlist_id`, `thumbnail_asset_id` (FK -> `assets.id` ON DELETE SET NULL), `publish_title`, `publish_description`, `publish_tags` (JSON), `publish_category_id`, `resumable_session_uri`, `bytes_uploaded`, `total_bytes`, `youtube_video_id`, `processing_status`, `thumbnail_status`, `last_error_code`, `last_error_message`, `attempt_count`, `completed_at`.
9. **`publishing_history`**: `id` (PK), `project_id` (nullable FK -> `projects.id` ON DELETE SET NULL), `is_direct` (`0|1`), `video_id` (FK -> `videos.id` ON DELETE SET NULL), `publishing_job_id` (UNIQUE FK `ON DELETE SET NULL`), `video_title`, `source_filename`, `thumbnail_snapshot_path`, `youtube_video_id`, `youtube_url`, `privacy_status`, `upload_status` (`Draft|Ready|Uploading|Processing|Scheduled|Published|Failed|Cancelled`), `thumbnail_status`, `bytes_uploaded`, `total_bytes`, `scheduled_publish_at`, `published_at`, `completed_at`, `error_details`.
10. **`application_settings`**: singleton `id = 1` (`CHECK (id = 1)`), seeded with `default_privacy = 'private'`, `default_timezone = 'UTC'`, `image_provider = 'none'`.

---

## 3. Indexes

- `idx_projects_status_updated` on `(status, updated_at DESC)`
- `idx_videos_sha256_checksum` on `(sha256_checksum) WHERE sha256_checksum IS NOT NULL`
- `idx_assets_project_created` on `(project_id, created_at DESC)`
- `uq_assets_active_thumbnail` (partial unique) on `(project_id) WHERE asset_type = 'thumbnail' AND is_active = 1`
- `idx_youtube_connections_status` on `(status)`
- `idx_publishing_jobs_project_created` on `(project_id, created_at DESC)`
- `idx_publishing_jobs_connection_id` on `(youtube_connection_id)`
- `idx_publishing_jobs_status_updated` on `(status, updated_at DESC)`
- `uq_publishing_jobs_active_project` (partial unique) on `(project_id) WHERE project_id IS NOT NULL AND status IN ('Ready', 'Uploading', 'Processing')`
- `idx_publishing_history_project_created` on `(project_id, created_at DESC)`
- `idx_publishing_history_status_created` on `(upload_status, created_at DESC)`
- `idx_publishing_history_published_at` on `(published_at DESC)`
