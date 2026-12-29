-- Wedding Core V1.1 — Migration 0005: Staged Purge Tombstone (full_purged_at)
-- Separates partial archive-retention guest purge (purged_at) from full 15-day expiry wipe (full_purged_at)
-- so an earlier archive-retention purge never prevents full wedding/event/revision/media/PII expiry cleanup.

ALTER TABLE weddings ADD COLUMN full_purged_at TEXT;

CREATE INDEX IF NOT EXISTS idx_weddings_expiry_full_purge
  ON weddings(full_purged_at, expires_at)
  WHERE full_purged_at IS NULL AND expires_at IS NOT NULL;
