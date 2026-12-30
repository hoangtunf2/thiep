export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

/**
 * Atomic single-statement D1 fixed-window rate limiter.
 * Eliminates read-modify-write race conditions under concurrent requests.
 */
export async function checkRateLimit(
  db: D1Database,
  bucketKey: string,
  maxRequests: number,
  windowMs = 60_000,
): Promise<RateLimitResult> {
  const now = Date.now();
  const nextResetAt = now + windowMs;

  const row = await db
    .prepare(
      `INSERT INTO rate_limit_buckets (bucket_key, count, window_reset_at)
       VALUES (?, 1, ?)
       ON CONFLICT(bucket_key) DO UPDATE SET
         count = CASE
           WHEN rate_limit_buckets.window_reset_at <= ? THEN 1
           ELSE rate_limit_buckets.count + 1
         END,
         window_reset_at = CASE
           WHEN rate_limit_buckets.window_reset_at <= ? THEN excluded.window_reset_at
           ELSE rate_limit_buckets.window_reset_at
         END
       RETURNING count, window_reset_at`,
    )
    .bind(bucketKey, nextResetAt, now, now)
    .first<{ count: number; window_reset_at: number }>();

  const count = row?.count ?? maxRequests + 1;
  const resetAt = row?.window_reset_at ?? nextResetAt;

  return {
    allowed: count <= maxRequests,
    remaining: Math.max(0, maxRequests - count),
    resetAt,
  };
}

/**
 * Stage 1 (archive-retention guest purge): eligible when manually archived past retention_days and guest data not yet purged.
 */
const ARCHIVE_PURGE_ELIGIBLE_SQL = `
  EXISTS (
    SELECT 1 FROM weddings
    WHERE id = ?
      AND status = 'archived'
      AND purged_at IS NULL
      AND datetime(updated_at, '+' || retention_days || ' days') <= datetime(?)
  )
`;

/**
 * Stage 2 (full 15-day expiry wipe): eligible when full_purged_at IS NULL and wedding expires_at <= live UTC 'now'.
 * Intentionally independent of purged_at so an earlier Stage 1 archive-retention purge NEVER blocks full expiry wipe.
 */
const EXPIRY_FULL_PURGE_ELIGIBLE_SQL = `
  EXISTS (
    SELECT 1 FROM weddings
    WHERE id = ?
      AND full_purged_at IS NULL
      AND expires_at IS NOT NULL
      AND strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  )
`;

/**
 * Purge expired rate-limit buckets, expired/revoked sessions, archived weddings past retention_days (Stage 1),
 * AND published weddings past their active 15-day (or extended) expires_at deadline (Stage 2 full wipe).
 *
 * - Bounded by batchLimit (default 10 per invocation) to stay well within Cloudflare Free Tier Cron/D1 limits.
 * - Executes ALL deletes, lease invalidation, PII scrubbing, AND tombstoning in ONE SINGLE ATOMIC db.batch() per wedding.
 * - Stage 2 scrubs wedding display fields, slug (to non-PII 'purged-<id>'), audit slug metadata, events, revisions, media, and guest tables.
 */
export async function runLifecycleCleanup(
  db: D1Database,
  options?: { weddingId?: string; batchLimit?: number },
): Promise<{
  deletedBuckets: number;
  deletedSessions: number;
  purgedArchivedWeddings: number;
  purgedExpiredWeddings: number;
}> {
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const batchLimit = Math.min(25, Math.max(1, options?.batchLimit ?? 10));

  const [bucketRes, sessionRes] = await Promise.all([
    db
      .prepare("DELETE FROM rate_limit_buckets WHERE window_reset_at <= ?")
      .bind(nowMs)
      .run(),
    db
      .prepare("DELETE FROM admin_sessions WHERE expires_at <= ? OR revoked_at IS NOT NULL")
      .bind(nowIso)
      .run(),
  ]);

  // Stage 2: Scan weddings past their wedding-level expires_at deadline where full_purged_at IS NULL (even if purged_at was already set by Stage 1!)
  const dueExpired = options?.weddingId
    ? await db
        .prepare(
          `SELECT id FROM weddings
           WHERE id = ?
             AND full_purged_at IS NULL
             AND expires_at IS NOT NULL
             AND strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           LIMIT ?`,
        )
        .bind(options.weddingId, batchLimit)
        .all<{ id: string }>()
    : await db
        .prepare(
          `SELECT id FROM weddings
           WHERE full_purged_at IS NULL
             AND expires_at IS NOT NULL
             AND strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
           ORDER BY expires_at ASC
           LIMIT ?`,
        )
        .bind(batchLimit)
        .all<{ id: string }>();

  let purgedExpiredWeddings = 0;
  for (const w of dueExpired.results) {
    const purgedSlug = `purged-${w.id.replace(/[^a-zA-Z0-9-]/g, "").slice(0, 48)}`;
    // Atomic single-batch FULL wipe of ALL wedding-private data + non-PII tombstone (including slug & legacy audit slug scrub)
    const batchResults = await db.batch([
      db
        .prepare(`DELETE FROM delivery_jobs WHERE wedding_id = ? AND ${EXPIRY_FULL_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id),
      db
        .prepare(`DELETE FROM rsvp_requests WHERE wedding_id = ? AND ${EXPIRY_FULL_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id),
      db
        .prepare(`DELETE FROM rsvps WHERE wedding_id = ? AND ${EXPIRY_FULL_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id),
      db
        .prepare(`DELETE FROM wishes WHERE wedding_id = ? AND ${EXPIRY_FULL_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id),
      db
        .prepare(`DELETE FROM invitation_tokens WHERE wedding_id = ? AND ${EXPIRY_FULL_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id),
      db
        .prepare(`DELETE FROM guest_import_items WHERE wedding_id = ? AND ${EXPIRY_FULL_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id),
      db
        .prepare(`DELETE FROM guest_events WHERE wedding_id = ? AND ${EXPIRY_FULL_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id),
      db
        .prepare(`DELETE FROM invitations WHERE wedding_id = ? AND ${EXPIRY_FULL_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id),
      db
        .prepare(`DELETE FROM guests WHERE wedding_id = ? AND ${EXPIRY_FULL_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id),
      db
        .prepare(`DELETE FROM wedding_media_blobs WHERE wedding_id = ? AND ${EXPIRY_FULL_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id),
      db
        .prepare(`DELETE FROM media_assets WHERE wedding_id = ? AND ${EXPIRY_FULL_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id),
      db
        .prepare(`DELETE FROM publication_revisions WHERE wedding_id = ? AND ${EXPIRY_FULL_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id),
      db
        .prepare(`DELETE FROM wedding_events WHERE wedding_id = ? AND ${EXPIRY_FULL_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id),
      db
        .prepare(
          `UPDATE guest_imports
           SET status = CASE WHEN status = 'in_progress' THEN 'failed' ELSE status END,
               lease_generation = lease_generation + 1,
               result_json = '{"purged":true}',
               errors_json = '[]',
               counts_json = '{"purged":true}',
               updated_at = ?
           WHERE wedding_id = ? AND ${EXPIRY_FULL_PURGE_ELIGIBLE_SQL}`,
        )
        .bind(nowIso, w.id, w.id),
      db
        .prepare(
          `UPDATE audit_events
           SET metadata_minimal = '{"purged":true}'
           WHERE wedding_id = ?
             AND event_type = 'wedding.created'
             AND ${EXPIRY_FULL_PURGE_ELIGIBLE_SQL}`,
        )
        .bind(w.id, w.id),
      db
        .prepare(
          `UPDATE weddings
           SET status = 'archived',
               slug = ?,
               published_revision_id = NULL,
               title = '[PURGED]',
               bride_name = '[PURGED]',
               groom_name = '[PURGED]',
               theme_json = '{}',
               draft_content_json = '{}',
               purged_at = COALESCE(purged_at, ?),
               full_purged_at = ?,
               updated_at = ?
           WHERE id = ?
             AND full_purged_at IS NULL
             AND expires_at IS NOT NULL
             AND strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
        )
        .bind(purgedSlug, nowIso, nowIso, nowIso, w.id),
    ]);

    const tombstoneResult = batchResults[batchResults.length - 1];
    if ((tombstoneResult?.meta.changes ?? 0) === 1) {
      purgedExpiredWeddings++;
    }
  }

  // Stage 1: Scan manually archived weddings past retention_days where guest data has not yet been purged (purged_at IS NULL)
  const remainingBudget = Math.max(1, batchLimit - purgedExpiredWeddings);
  const dueArchived = options?.weddingId
    ? await db
        .prepare(
          `SELECT id FROM weddings
           WHERE id = ?
             AND status = 'archived'
             AND purged_at IS NULL
             AND datetime(updated_at, '+' || retention_days || ' days') <= datetime(?)
           LIMIT ?`,
        )
        .bind(options.weddingId, nowIso, remainingBudget)
        .all<{ id: string }>()
    : await db
        .prepare(
          `SELECT id FROM weddings
           WHERE status = 'archived'
             AND purged_at IS NULL
             AND datetime(updated_at, '+' || retention_days || ' days') <= datetime(?)
           ORDER BY updated_at ASC
           LIMIT ?`,
        )
        .bind(nowIso, remainingBudget)
        .all<{ id: string }>();

  let purgedArchivedWeddings = 0;
  for (const w of dueArchived.results) {
    const batchResults = await db.batch([
      db
        .prepare(`DELETE FROM delivery_jobs WHERE wedding_id = ? AND ${ARCHIVE_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id, nowIso),
      db
        .prepare(`DELETE FROM rsvp_requests WHERE wedding_id = ? AND ${ARCHIVE_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id, nowIso),
      db
        .prepare(`DELETE FROM rsvps WHERE wedding_id = ? AND ${ARCHIVE_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id, nowIso),
      db
        .prepare(`DELETE FROM wishes WHERE wedding_id = ? AND ${ARCHIVE_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id, nowIso),
      db
        .prepare(`DELETE FROM invitation_tokens WHERE wedding_id = ? AND ${ARCHIVE_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id, nowIso),
      db
        .prepare(`DELETE FROM guest_import_items WHERE wedding_id = ? AND ${ARCHIVE_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id, nowIso),
      db
        .prepare(`DELETE FROM guest_events WHERE wedding_id = ? AND ${ARCHIVE_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id, nowIso),
      db
        .prepare(`DELETE FROM invitations WHERE wedding_id = ? AND ${ARCHIVE_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id, nowIso),
      db
        .prepare(`DELETE FROM guests WHERE wedding_id = ? AND ${ARCHIVE_PURGE_ELIGIBLE_SQL}`)
        .bind(w.id, w.id, nowIso),
      db
        .prepare(
          `UPDATE guest_imports
           SET status = CASE WHEN status = 'in_progress' THEN 'failed' ELSE status END,
               lease_generation = lease_generation + 1,
               result_json = '{"purged":true}',
               errors_json = '[]',
               counts_json = '{"purged":true}',
               updated_at = ?
           WHERE wedding_id = ? AND ${ARCHIVE_PURGE_ELIGIBLE_SQL}`,
        )
        .bind(nowIso, w.id, w.id, nowIso),
      db
        .prepare(
          `UPDATE weddings
           SET purged_at = ?
           WHERE id = ?
             AND status = 'archived'
             AND purged_at IS NULL
             AND datetime(updated_at, '+' || retention_days || ' days') <= datetime(?)`,
        )
        .bind(nowIso, w.id, nowIso),
    ]);

    const tombstoneResult = batchResults[batchResults.length - 1];
    if ((tombstoneResult?.meta.changes ?? 0) === 1) {
      purgedArchivedWeddings++;
    }
  }

  return {
    deletedBuckets: bucketRes.meta.changes ?? 0,
    deletedSessions: sessionRes.meta.changes ?? 0,
    purgedArchivedWeddings,
    purgedExpiredWeddings,
  };
}
