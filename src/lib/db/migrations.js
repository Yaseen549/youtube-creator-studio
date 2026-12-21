/**
 * Ordered SQLite schema migrations for Creator Studio.
 * Applied automatically and tracked in `schema_migrations`.
 * Never edit an already-released migration; append a new versioned entry instead.
 */

export const SQLITE_MIGRATIONS = [
  {
    version: '20261221170000',
    name: 'initial_sqlite_schema',
    sql: `
      CREATE TABLE IF NOT EXISTS projects (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL DEFAULT 'Untitled Project' CHECK (length(trim(title)) > 0),
        status TEXT NOT NULL DEFAULT 'Draft' CHECK (
          status IN ('Draft', 'Ready', 'Uploading', 'Processing', 'Published', 'Failed', 'Cancelled')
        ),
        video_format TEXT NOT NULL DEFAULT 'shorts' CHECK (
          video_format IN ('shorts', 'standard', 'square')
        ),
        user_context TEXT,
        ai_analysis TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      CREATE TABLE IF NOT EXISTS videos (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
        original_filename TEXT NOT NULL,
        stored_filename TEXT NOT NULL,
        storage_path TEXT NOT NULL,
        mime_type TEXT NOT NULL DEFAULT 'video/mp4',
        file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes > 0),
        duration_seconds REAL CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
        width INTEGER CHECK (width IS NULL OR width > 0),
        height INTEGER CHECK (height IS NULL OR height > 0),
        fps REAL CHECK (fps IS NULL OR fps > 0),
        aspect_ratio TEXT,
        video_codec TEXT,
        audio_codec TEXT,
        bitrate_bps INTEGER CHECK (bitrate_bps IS NULL OR bitrate_bps > 0),
        inspection_source TEXT NOT NULL DEFAULT 'none' CHECK (
          inspection_source IN ('ffprobe', 'browser', 'hybrid', 'none')
        ),
        inspection_details TEXT NOT NULL DEFAULT '{}',
        sha256_checksum TEXT,
        is_valid INTEGER NOT NULL DEFAULT 0 CHECK (is_valid IN (0, 1)),
        validation_errors TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      CREATE TABLE IF NOT EXISTS scripts (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
        content TEXT,
        source TEXT NOT NULL DEFAULT 'none' CHECK (source IN ('manual', 'file', 'none')),
        source_filename TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      CREATE TABLE IF NOT EXISTS video_metadata (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL UNIQUE REFERENCES projects(id) ON DELETE CASCADE,
        selected_title TEXT,
        title_options TEXT NOT NULL DEFAULT '[]',
        short_description TEXT,
        long_description TEXT,
        hashtags TEXT NOT NULL DEFAULT '[]',
        search_tags TEXT NOT NULL DEFAULT '[]',
        category_id TEXT,
        category_name TEXT,
        suggested_playlist_id TEXT,
        suggested_playlist_name TEXT,
        thumbnail_text TEXT,
        thumbnail_concept TEXT,
        pinned_comment TEXT,
        chapters TEXT NOT NULL DEFAULT '[]',
        made_for_kids INTEGER NOT NULL DEFAULT 0 CHECK (made_for_kids IN (0, 1)),
        edited_fields TEXT NOT NULL DEFAULT '{}',
        ai_provider TEXT,
        ai_model TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      CREATE TABLE IF NOT EXISTS assets (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        asset_type TEXT NOT NULL DEFAULT 'thumbnail' CHECK (
          asset_type IN ('thumbnail', 'generated_image', 'other')
        ),
        source_type TEXT NOT NULL DEFAULT 'uploaded' CHECK (
          source_type IN ('uploaded', 'ai_generated')
        ),
        original_filename TEXT,
        stored_filename TEXT NOT NULL,
        storage_path TEXT NOT NULL,
        mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
        file_size_bytes INTEGER NOT NULL CHECK (file_size_bytes > 0 AND file_size_bytes <= 52428800),
        width INTEGER CHECK (width IS NULL OR width > 0),
        height INTEGER CHECK (height IS NULL OR height > 0),
        is_valid INTEGER NOT NULL DEFAULT 0 CHECK (is_valid IN (0, 1)),
        is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
        validation_errors TEXT NOT NULL DEFAULT '[]',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      CREATE TABLE IF NOT EXISTS youtube_connections (
        id TEXT PRIMARY KEY,
        google_subject_id TEXT,
        channel_id TEXT NOT NULL UNIQUE,
        channel_title TEXT NOT NULL,
        channel_handle TEXT,
        channel_avatar_url TEXT,
        granted_scopes TEXT NOT NULL DEFAULT '[]',
        encrypted_refresh_token TEXT,
        encryption_iv TEXT,
        encryption_tag TEXT,
        key_version INTEGER NOT NULL DEFAULT 1,
        status TEXT NOT NULL DEFAULT 'connected' CHECK (
          status IN ('connected', 'expired', 'revoked', 'error')
        ),
        last_verified_at TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        CHECK (
          status <> 'connected'
          OR (
            encrypted_refresh_token IS NOT NULL
            AND encryption_iv IS NOT NULL
            AND encryption_tag IS NOT NULL
          )
        )
      );

      CREATE TABLE IF NOT EXISTS publishing_jobs (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        youtube_connection_id TEXT NOT NULL REFERENCES youtube_connections(id) ON DELETE RESTRICT,
        idempotency_key TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'Ready' CHECK (
          status IN ('Ready', 'Uploading', 'Processing', 'Published', 'Failed', 'Cancelled')
        ),
        privacy_status TEXT NOT NULL DEFAULT 'private' CHECK (
          privacy_status IN ('private', 'unlisted', 'public')
        ),
        made_for_kids INTEGER NOT NULL DEFAULT 0 CHECK (made_for_kids IN (0, 1)),
        scheduled_publish_at TEXT,
        scheduled_timezone TEXT,
        playlist_id TEXT,
        resumable_session_uri TEXT,
        bytes_uploaded INTEGER NOT NULL DEFAULT 0 CHECK (bytes_uploaded >= 0),
        total_bytes INTEGER CHECK (total_bytes IS NULL OR total_bytes > 0),
        youtube_video_id TEXT,
        processing_status TEXT,
        thumbnail_status TEXT NOT NULL DEFAULT 'pending' CHECK (
          thumbnail_status IN ('pending', 'uploaded', 'failed', 'skipped')
        ),
        last_error_code TEXT,
        last_error_message TEXT,
        attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        CHECK (scheduled_publish_at IS NULL OR privacy_status = 'private')
      );

      CREATE TABLE IF NOT EXISTS publishing_history (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        publishing_job_id TEXT UNIQUE REFERENCES publishing_jobs(id) ON DELETE SET NULL,
        video_title TEXT NOT NULL,
        source_filename TEXT NOT NULL,
        thumbnail_snapshot_path TEXT,
        youtube_video_id TEXT,
        youtube_url TEXT,
        privacy_status TEXT NOT NULL DEFAULT 'private' CHECK (
          privacy_status IN ('private', 'unlisted', 'public')
        ),
        upload_status TEXT NOT NULL DEFAULT 'Draft' CHECK (
          upload_status IN ('Draft', 'Ready', 'Uploading', 'Processing', 'Published', 'Failed', 'Cancelled')
        ),
        thumbnail_status TEXT NOT NULL DEFAULT 'pending' CHECK (
          thumbnail_status IN ('pending', 'uploaded', 'failed', 'skipped')
        ),
        scheduled_publish_at TEXT,
        published_at TEXT,
        error_details TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      CREATE TABLE IF NOT EXISTS application_settings (
        id INTEGER PRIMARY KEY CHECK (id = 1),
        default_privacy TEXT NOT NULL DEFAULT 'private' CHECK (
          default_privacy IN ('private', 'unlisted', 'public')
        ),
        default_made_for_kids INTEGER NOT NULL DEFAULT 0 CHECK (default_made_for_kids IN (0, 1)),
        default_timezone TEXT NOT NULL DEFAULT 'UTC',
        default_category_id TEXT NOT NULL DEFAULT '27',
        ai_provider TEXT NOT NULL DEFAULT 'gemini',
        ai_model TEXT NOT NULL DEFAULT 'gemini-2.5-flash',
        image_provider TEXT NOT NULL DEFAULT 'none',
        preferences TEXT NOT NULL DEFAULT '{}',
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      INSERT OR IGNORE INTO application_settings (
        id, default_privacy, default_made_for_kids, default_timezone,
        default_category_id, ai_provider, ai_model, image_provider
      ) VALUES (1, 'private', 0, 'UTC', '27', 'gemini', 'gemini-2.5-flash', 'none');

      CREATE INDEX IF NOT EXISTS idx_projects_status_updated
        ON projects (status, updated_at DESC);

      CREATE INDEX IF NOT EXISTS idx_videos_sha256_checksum
        ON videos (sha256_checksum)
        WHERE sha256_checksum IS NOT NULL;

      CREATE INDEX IF NOT EXISTS idx_assets_project_created
        ON assets (project_id, created_at DESC);

      CREATE UNIQUE INDEX IF NOT EXISTS uq_assets_active_thumbnail
        ON assets (project_id)
        WHERE asset_type = 'thumbnail' AND is_active = 1;

      CREATE INDEX IF NOT EXISTS idx_youtube_connections_status
        ON youtube_connections (status);

      CREATE INDEX IF NOT EXISTS idx_publishing_jobs_project_created
        ON publishing_jobs (project_id, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_publishing_jobs_connection_id
        ON publishing_jobs (youtube_connection_id);

      CREATE INDEX IF NOT EXISTS idx_publishing_jobs_status_updated
        ON publishing_jobs (status, updated_at DESC);

      CREATE UNIQUE INDEX IF NOT EXISTS uq_publishing_jobs_active_project
        ON publishing_jobs (project_id)
        WHERE status IN ('Ready', 'Uploading', 'Processing');

      CREATE INDEX IF NOT EXISTS idx_publishing_history_project_created
        ON publishing_history (project_id, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_publishing_history_status_created
        ON publishing_history (upload_status, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_publishing_history_published_at
        ON publishing_history (published_at DESC);
    `,
  },
  {
    version: '20261221180000',
    name: 'youtube_channel_details',
    sql: `
      ALTER TABLE youtube_connections ADD COLUMN channel_description TEXT;
      ALTER TABLE youtube_connections ADD COLUMN subscriber_count INTEGER;
      ALTER TABLE youtube_connections ADD COLUMN video_count INTEGER;
      ALTER TABLE youtube_connections ADD COLUMN hidden_subscriber_count INTEGER NOT NULL DEFAULT 0 CHECK (hidden_subscriber_count IN (0, 1));
      ALTER TABLE youtube_connections ADD COLUMN last_error_message TEXT;
    `,
  },
  {
    version: '20261221190000',
    name: 'publishing_manager_columns',
    sql: `
      ALTER TABLE publishing_jobs ADD COLUMN thumbnail_asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL;
      ALTER TABLE publishing_jobs ADD COLUMN publish_title TEXT;
      ALTER TABLE publishing_jobs ADD COLUMN publish_description TEXT;
      ALTER TABLE publishing_jobs ADD COLUMN publish_tags TEXT NOT NULL DEFAULT '[]';
      ALTER TABLE publishing_jobs ADD COLUMN publish_category_id TEXT;
      ALTER TABLE publishing_jobs ADD COLUMN completed_at TEXT;

      CREATE TABLE publishing_history_new (
        id TEXT PRIMARY KEY,
        project_id TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
        video_id TEXT REFERENCES videos(id) ON DELETE SET NULL,
        publishing_job_id TEXT UNIQUE REFERENCES publishing_jobs(id) ON DELETE SET NULL,
        video_title TEXT NOT NULL,
        source_filename TEXT NOT NULL,
        thumbnail_snapshot_path TEXT,
        youtube_video_id TEXT,
        youtube_url TEXT,
        privacy_status TEXT NOT NULL DEFAULT 'private' CHECK (
          privacy_status IN ('private', 'unlisted', 'public')
        ),
        upload_status TEXT NOT NULL DEFAULT 'Draft' CHECK (
          upload_status IN ('Draft', 'Ready', 'Uploading', 'Processing', 'Scheduled', 'Published', 'Failed', 'Cancelled')
        ),
        thumbnail_status TEXT NOT NULL DEFAULT 'pending' CHECK (
          thumbnail_status IN ('pending', 'uploaded', 'failed', 'skipped')
        ),
        bytes_uploaded INTEGER NOT NULL DEFAULT 0 CHECK (bytes_uploaded >= 0),
        total_bytes INTEGER CHECK (total_bytes IS NULL OR total_bytes > 0),
        scheduled_publish_at TEXT,
        published_at TEXT,
        completed_at TEXT,
        error_details TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      INSERT INTO publishing_history_new (
        id, project_id, publishing_job_id, video_title, source_filename,
        thumbnail_snapshot_path, youtube_video_id, youtube_url, privacy_status,
        upload_status, thumbnail_status, scheduled_publish_at, published_at,
        error_details, created_at, updated_at
      )
      SELECT
        id, project_id, publishing_job_id, video_title, source_filename,
        thumbnail_snapshot_path, youtube_video_id, youtube_url, privacy_status,
        upload_status, thumbnail_status, scheduled_publish_at, published_at,
        error_details, created_at, updated_at
      FROM publishing_history;

      DROP TABLE publishing_history;
      ALTER TABLE publishing_history_new RENAME TO publishing_history;

      CREATE INDEX IF NOT EXISTS idx_publishing_history_project_created
        ON publishing_history (project_id, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_publishing_history_status_created
        ON publishing_history (upload_status, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_publishing_history_published_at
        ON publishing_history (published_at DESC);
    `,
  },
  {
    version: '20261221200000',
    name: 'direct_publish_history',
    sql: `
      CREATE TABLE publishing_jobs_new (
        id TEXT PRIMARY KEY,
        project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
        is_direct INTEGER NOT NULL DEFAULT 0 CHECK (is_direct IN (0, 1)),
        temp_session_id TEXT,
        source_filename TEXT,
        source_mime_type TEXT,
        temp_storage_path TEXT,
        temp_thumbnail_path TEXT,
        temp_thumbnail_mime TEXT,
        youtube_connection_id TEXT NOT NULL REFERENCES youtube_connections(id) ON DELETE RESTRICT,
        idempotency_key TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'Ready' CHECK (
          status IN ('Ready', 'Uploading', 'Processing', 'Published', 'Failed', 'Cancelled')
        ),
        privacy_status TEXT NOT NULL DEFAULT 'private' CHECK (
          privacy_status IN ('private', 'unlisted', 'public')
        ),
        made_for_kids INTEGER NOT NULL DEFAULT 0 CHECK (made_for_kids IN (0, 1)),
        scheduled_publish_at TEXT,
        scheduled_timezone TEXT,
        playlist_id TEXT,
        thumbnail_asset_id TEXT REFERENCES assets(id) ON DELETE SET NULL,
        publish_title TEXT,
        publish_description TEXT,
        publish_tags TEXT NOT NULL DEFAULT '[]',
        publish_category_id TEXT,
        resumable_session_uri TEXT,
        bytes_uploaded INTEGER NOT NULL DEFAULT 0 CHECK (bytes_uploaded >= 0),
        total_bytes INTEGER CHECK (total_bytes IS NULL OR total_bytes > 0),
        youtube_video_id TEXT,
        processing_status TEXT,
        thumbnail_status TEXT NOT NULL DEFAULT 'pending' CHECK (
          thumbnail_status IN ('pending', 'uploaded', 'failed', 'skipped')
        ),
        last_error_code TEXT,
        last_error_message TEXT,
        attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
        completed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        CHECK (scheduled_publish_at IS NULL OR privacy_status = 'private')
      );

      INSERT INTO publishing_jobs_new (
        id, project_id, is_direct, youtube_connection_id, idempotency_key, status,
        privacy_status, made_for_kids, scheduled_publish_at, scheduled_timezone,
        playlist_id, thumbnail_asset_id, publish_title, publish_description,
        publish_tags, publish_category_id, resumable_session_uri, bytes_uploaded,
        total_bytes, youtube_video_id, processing_status, thumbnail_status,
        last_error_code, last_error_message, attempt_count, completed_at,
        created_at, updated_at
      )
      SELECT
        id, project_id, 0, youtube_connection_id, idempotency_key, status,
        privacy_status, made_for_kids, scheduled_publish_at, scheduled_timezone,
        playlist_id, thumbnail_asset_id, publish_title, publish_description,
        publish_tags, publish_category_id, resumable_session_uri, bytes_uploaded,
        total_bytes, youtube_video_id, processing_status, thumbnail_status,
        last_error_code, last_error_message, attempt_count, completed_at,
        created_at, updated_at
      FROM publishing_jobs;

      CREATE TABLE publishing_history_new (
        id TEXT PRIMARY KEY,
        project_id TEXT REFERENCES projects(id) ON DELETE SET NULL,
        is_direct INTEGER NOT NULL DEFAULT 0 CHECK (is_direct IN (0, 1)),
        video_id TEXT REFERENCES videos(id) ON DELETE SET NULL,
        publishing_job_id TEXT UNIQUE REFERENCES publishing_jobs_new(id) ON DELETE SET NULL,
        video_title TEXT NOT NULL,
        source_filename TEXT NOT NULL,
        thumbnail_snapshot_path TEXT,
        youtube_video_id TEXT,
        youtube_url TEXT,
        privacy_status TEXT NOT NULL DEFAULT 'private' CHECK (
          privacy_status IN ('private', 'unlisted', 'public')
        ),
        upload_status TEXT NOT NULL DEFAULT 'Draft' CHECK (
          upload_status IN ('Draft', 'Ready', 'Uploading', 'Processing', 'Scheduled', 'Published', 'Failed', 'Cancelled')
        ),
        thumbnail_status TEXT NOT NULL DEFAULT 'pending' CHECK (
          thumbnail_status IN ('pending', 'uploaded', 'failed', 'skipped')
        ),
        bytes_uploaded INTEGER NOT NULL DEFAULT 0 CHECK (bytes_uploaded >= 0),
        total_bytes INTEGER CHECK (total_bytes IS NULL OR total_bytes > 0),
        scheduled_publish_at TEXT,
        published_at TEXT,
        completed_at TEXT,
        error_details TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );

      INSERT INTO publishing_history_new (
        id, project_id, is_direct, video_id, publishing_job_id, video_title,
        source_filename, thumbnail_snapshot_path, youtube_video_id, youtube_url,
        privacy_status, upload_status, thumbnail_status, bytes_uploaded,
        total_bytes, scheduled_publish_at, published_at, completed_at,
        error_details, created_at, updated_at
      )
      SELECT
        id, project_id, 0, video_id, publishing_job_id, video_title,
        source_filename, thumbnail_snapshot_path, youtube_video_id, youtube_url,
        privacy_status, upload_status, thumbnail_status, bytes_uploaded,
        total_bytes, scheduled_publish_at, published_at, completed_at,
        error_details, created_at, updated_at
      FROM publishing_history;

      DROP TABLE publishing_history;
      DROP TABLE publishing_jobs;
      ALTER TABLE publishing_jobs_new RENAME TO publishing_jobs;
      ALTER TABLE publishing_history_new RENAME TO publishing_history;

      CREATE INDEX IF NOT EXISTS idx_publishing_jobs_project_created
        ON publishing_jobs (project_id, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_publishing_jobs_connection_id
        ON publishing_jobs (youtube_connection_id);

      CREATE INDEX IF NOT EXISTS idx_publishing_jobs_status_updated
        ON publishing_jobs (status, updated_at DESC);

      CREATE UNIQUE INDEX IF NOT EXISTS uq_publishing_jobs_active_project
        ON publishing_jobs (project_id)
        WHERE project_id IS NOT NULL AND status IN ('Ready', 'Uploading', 'Processing');

      CREATE INDEX IF NOT EXISTS idx_publishing_history_project_created
        ON publishing_history (project_id, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_publishing_history_status_created
        ON publishing_history (upload_status, created_at DESC);

      CREATE INDEX IF NOT EXISTS idx_publishing_history_published_at
        ON publishing_history (published_at DESC);
    `,
  },
];
