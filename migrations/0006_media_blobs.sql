-- Migration 0006: Free-tier D1 binary blob storage for studio-uploaded wedding photos (max 512 KB per image)
-- Automatically cascades and is explicitly wiped during 15-day expiry Cron cleanup.
CREATE TABLE IF NOT EXISTS wedding_media_blobs (
  media_id TEXT PRIMARY KEY,
  wedding_id TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  data BLOB NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (media_id) REFERENCES media_assets(id) ON DELETE CASCADE,
  FOREIGN KEY (wedding_id) REFERENCES weddings(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_media_blobs_wedding ON wedding_media_blobs(wedding_id);
