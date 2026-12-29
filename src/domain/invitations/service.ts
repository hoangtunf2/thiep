import type {
  GuestRow,
  InvitationTokenRow,
  PublicationRevisionRow,
  PublicInvitationDto,
  RsvpRow,
  WeddingRow,
} from "../../db/types";
import type { PublishedWeddingContent } from "../weddings/service";
import { buildInviteUrl, recordAuditEvent } from "../../db/queries";
import { runAtomicBatch } from "../../db/transactions";
import {
  decryptToken,
  encryptToken,
  generateOpaqueToken,
  sha256Hex,
} from "../../security/tokens";

export interface ResolvedActiveInvite {
  invite: InvitationTokenRow;
  guest: GuestRow;
  wedding: WeddingRow;
  revision: PublicationRevisionRow;
  snapshot: PublishedWeddingContent;
  invitedEventIds: Set<string>;
  allowedPublishedEvents: PublishedWeddingContent["events"];
}

/**
 * Resolve a raw opaque token into an active, published invitation context.
 * Returns null uniformly when:
 * - token does not exist, is revoked, or is expired
 * - guest is inactive
 * - wedding is not published
 * - guest has 0 published events in scope (prevents returning invalid empty-events DTO or draft event access)
 */
export async function resolveActiveInvitationContext(
  db: D1Database,
  rawToken: string,
): Promise<ResolvedActiveInvite | null> {
  const tokenHash = await sha256Hex(rawToken);
  const invite = await db
    .prepare(
      `SELECT * FROM invitation_tokens
       WHERE token_hash = ?
         AND revoked_at IS NULL
         AND (expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`,
    )
    .bind(tokenHash)
    .first<InvitationTokenRow>();

  if (!invite) return null;

  const [guest, wedding] = await Promise.all([
    db
      .prepare("SELECT * FROM guests WHERE id = ? AND wedding_id = ? AND active = 1")
      .bind(invite.guest_id, invite.wedding_id)
      .first<GuestRow>(),
    db
      .prepare(
        `SELECT * FROM weddings
         WHERE id = ?
           AND status = 'published'
           AND purged_at IS NULL
           AND published_revision_id IS NOT NULL
           AND (expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`,
      )
      .bind(invite.wedding_id)
      .first<WeddingRow>(),
  ]);

  if (!guest || !wedding || !wedding.published_revision_id) {
    return null;
  }

  const [revision, guestEventsRes] = await Promise.all([
    db
      .prepare("SELECT * FROM publication_revisions WHERE id = ? AND wedding_id = ?")
      .bind(wedding.published_revision_id, wedding.id)
      .first<PublicationRevisionRow>(),
    db
      .prepare("SELECT event_id FROM guest_events WHERE guest_id = ? AND wedding_id = ?")
      .bind(guest.id, wedding.id)
      .all<{ event_id: string }>(),
  ]);

  if (!revision) return null;

  const snapshot = JSON.parse(revision.validated_content_json) as PublishedWeddingContent;
  const invitedEventIds = new Set(guestEventsRes.results.map((r) => r.event_id));

  // Strictly intersect guest_events with immutable published revision events (empty set NEVER grants all events)
  const allowedPublishedEvents = snapshot.events.filter((e) => invitedEventIds.has(e.id));
  if (allowedPublishedEvents.length === 0) {
    return null;
  }

  return {
    invite,
    guest,
    wedding,
    revision,
    snapshot,
    invitedEventIds,
    allowedPublishedEvents,
  };
}

/**
 * Build Public Invitation DTO (strictly read-only — does NOT mutate last_opened_at).
 * Reads RSVPs stably by (wedding_id, guest_id) so token rotation preserves guest responses.
 * Performs a final fail-closed SQL live-UTC re-verification AFTER reading RSVPs that fetches
 * the exact currently authorized published event IDs and filters BOTH wedding.events and
 * guest.rsvps by that live set (returning null -> 404 if 0 events remain or state changed).
 */
export async function buildPublicInvitationDto(
  db: D1Database,
  ctx: ResolvedActiveInvite,
): Promise<PublicInvitationDto | null> {
  const rsvpsRes = await db
    .prepare(
      `SELECT event_id, status, party_size, updated_at
       FROM rsvps
       WHERE wedding_id = ? AND guest_id = ?`,
    )
    .bind(ctx.wedding.id, ctx.guest.id)
    .all<Pick<RsvpRow, "event_id" | "status" | "party_size" | "updated_at">>();

  // Final fail-closed re-authorization against SQLite live UTC clock, token/guest/wedding state,
  // and exact currently authorized guest_events intersected with the active published revision.
  const stillAllowedEventsRes = await db
    .prepare(
      `SELECT DISTINCT ge.event_id
       FROM invitation_tokens t
       JOIN guests g ON g.id = t.guest_id AND g.wedding_id = t.wedding_id
       JOIN weddings w ON w.id = t.wedding_id
       JOIN publication_revisions pr ON pr.id = w.published_revision_id AND pr.wedding_id = w.id
       JOIN guest_events ge ON ge.guest_id = g.id AND ge.wedding_id = w.id
       JOIN json_each(pr.validated_content_json, '$.events') pe
         ON json_extract(pe.value, '$.id') = ge.event_id
       WHERE t.id = ?
         AND t.wedding_id = ?
         AND t.guest_id = ?
         AND t.revoked_at IS NULL
         AND (t.expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', t.expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         AND g.active = 1
         AND w.status = 'published'
         AND w.purged_at IS NULL
         AND w.published_revision_id = ?
         AND (w.expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', w.expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`,
    )
    .bind(ctx.invite.id, ctx.wedding.id, ctx.guest.id, ctx.revision.id)
    .all<{ event_id: string }>();

  const finalAllowedEventIds = new Set(stillAllowedEventsRes.results.map((r) => r.event_id));
  const finalAllowedEvents = ctx.allowedPublishedEvents.filter((e) =>
    finalAllowedEventIds.has(e.id),
  );

  if (finalAllowedEvents.length === 0) {
    return null;
  }

  return {
    apiVersion: "1",
    wedding: {
      title: ctx.snapshot.title,
      template: ctx.snapshot.template,
      theme: ctx.snapshot.theme,
      couple: ctx.snapshot.couple,
      ...(ctx.snapshot.story ? { story: ctx.snapshot.story } : {}),
      events: finalAllowedEvents,
      images: ctx.snapshot.images,
    },
    guest: {
      displayName: ctx.guest.display_name,
      salutation: ctx.guest.salutation,
      partySizeLimit: ctx.guest.party_size_limit,
      rsvps: rsvpsRes.results
        .filter((r) => finalAllowedEventIds.has(r.event_id))
        .map((r) => ({
          eventId: r.event_id,
          status: r.status,
          partySize: r.party_size,
          updatedAt: r.updated_at,
        })),
    },
    capabilities: {
      rsvp: true,
      wishes: true,
      publicGuestbook: Boolean(ctx.snapshot.publicGuestbook),
    },
  };
}

/**
 * Explicit user-triggered open tracking (separated from resolve to prevent prefetch/crawler inflation).
 * Enforces full live-UTC deadline, active token/guest, published non-purged wedding, and published event scope at SQL commit time.
 */
export async function recordExplicitInvitationOpen(
  db: D1Database,
  rawToken: string,
): Promise<{ ok: true; openedAt: string } | { ok: false }> {
  const ctx = await resolveActiveInvitationContext(db, rawToken);
  if (!ctx) return { ok: false };

  const nowIso = new Date().toISOString();
  const updateRes = await db
    .prepare(
      `UPDATE invitation_tokens
       SET last_opened_at = ?
       WHERE id = ?
         AND wedding_id = ?
         AND revoked_at IS NULL
         AND (expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         AND EXISTS (
           SELECT 1
           FROM guests g
           JOIN weddings w ON w.id = g.wedding_id
           JOIN publication_revisions pr ON pr.id = w.published_revision_id AND pr.wedding_id = w.id
           JOIN guest_events ge ON ge.guest_id = g.id AND ge.wedding_id = w.id
           JOIN json_each(pr.validated_content_json, '$.events') pe
             ON json_extract(pe.value, '$.id') = ge.event_id
           WHERE g.id = invitation_tokens.guest_id
             AND g.wedding_id = invitation_tokens.wedding_id
             AND g.active = 1
             AND w.status = 'published'
             AND w.purged_at IS NULL
             AND w.published_revision_id = ?
             AND (w.expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', w.expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         )`,
    )
    .bind(nowIso, ctx.invite.id, ctx.wedding.id, ctx.revision.id)
    .run();

  if ((updateRes.meta.changes ?? 0) === 0) {
    return { ok: false };
  }

  return { ok: true, openedAt: nowIso };
}

export async function issueOrReissueGuestToken(
  db: D1Database,
  env: Env,
  weddingId: string,
  guestId: string,
  actorId: string,
  mode: "issue" | "reissue",
  expiresAt?: string | null,
): Promise<
  | { ok: true; invite: { inviteId: string; inviteUrl: string; expiresAt: string | null } }
  | { ok: false; status: 404 | 409 | 410; error: string; message: string }
> {
  const weddingState = await db
    .prepare(
      `SELECT purged_at,
              CASE
                WHEN expires_at IS NOT NULL
                 AND strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) <= strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
                THEN 1 ELSE 0
              END AS is_expired
       FROM weddings WHERE id = ?`,
    )
    .bind(weddingId)
    .first<{ purged_at: string | null; is_expired: number }>();
  if (!weddingState) {
    return { ok: false, status: 404, error: "NOT_FOUND", message: "Wedding not found" };
  }
  if (weddingState.purged_at !== null) {
    return {
      ok: false,
      status: 410,
      error: "WEDDING_PURGED",
      message: "Wedding has been permanently purged and cannot issue or rotate tokens",
    };
  }
  if (weddingState.is_expired === 1) {
    return {
      ok: false,
      status: 410,
      error: "WEDDING_EXPIRED",
      message: "Wedding has expired and cannot issue or rotate tokens",
    };
  }

  const guest = await db
    .prepare("SELECT id FROM guests WHERE id = ? AND wedding_id = ? AND active = 1")
    .bind(guestId, weddingId)
    .first<{ id: string }>();

  if (!guest) {
    return { ok: false, status: 404, error: "NOT_FOUND", message: "Guest not found in this wedding" };
  }

  const nowIso = new Date().toISOString();

  if (mode === "issue") {
    const existingActive = await db
      .prepare(
        `SELECT id, expires_at FROM invitation_tokens
         WHERE wedding_id = ? AND guest_id = ? AND revoked_at IS NULL`,
      )
      .bind(weddingId, guestId)
      .first<{ id: string; expires_at: string | null }>();

    if (existingActive) {
      // If active and not expired, require explicit 'reissue' instead of creating duplicate active token
      if (!existingActive.expires_at || existingActive.expires_at > nowIso) {
        return {
          ok: false,
          status: 409,
          error: "ACTIVE_INVITE_EXISTS",
          message: "Guest already has an active invitation token; use action='reissue' to rotate",
        };
      }
      // Expired unrevoked token: revoke it first cleanly before issuing replacement
      await db
        .prepare("UPDATE invitation_tokens SET revoked_at = ? WHERE id = ? AND wedding_id = ?")
        .bind(nowIso, existingActive.id, weddingId)
        .run();
    }
  }

  // Up to 2 attempts for concurrent reissue rotation safely guarded by partial unique index
  for (let attempt = 0; attempt < 2; attempt++) {
    const rawToken = generateOpaqueToken(24);
    const tokenHash = await sha256Hex(rawToken);
    const encrypted = await encryptToken(rawToken, env.TOKEN_ENCRYPTION_KEY);
    const inviteId = `inv_${crypto.randomUUID()}`;
    const attemptNow = new Date().toISOString();

    const statements: D1PreparedStatement[] = [
      db
        .prepare(
          `INSERT OR IGNORE INTO invitations (id, wedding_id, guest_id, created_at)
           SELECT ?, ?, ?, ?
           WHERE EXISTS (
             SELECT 1 FROM weddings
             WHERE id = ?
               AND purged_at IS NULL
               AND (expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
           )`,
        )
        .bind(`invid_${guestId}`, weddingId, guestId, attemptNow, weddingId),
    ];

    if (mode === "reissue") {
      statements.push(
        db
          .prepare(
            `UPDATE invitation_tokens
             SET revoked_at = ?
             WHERE wedding_id = ? AND guest_id = ? AND revoked_at IS NULL
               AND EXISTS (
                 SELECT 1 FROM weddings
                 WHERE id = ?
                   AND purged_at IS NULL
                   AND (expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
               )`,
          )
          .bind(attemptNow, weddingId, guestId, weddingId),
      );
    }

    statements.push(
      db
        .prepare(
          `INSERT INTO invitation_tokens (
            id, wedding_id, guest_id, token_hash, token_ciphertext, token_iv, expires_at
          )
          SELECT ?, ?, ?, ?, ?, ?, ?
          WHERE EXISTS (
            SELECT 1 FROM weddings w
            JOIN guests g ON g.wedding_id = w.id AND g.id = ? AND g.active = 1
            WHERE w.id = ?
              AND w.purged_at IS NULL
              AND (w.expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', w.expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
          )`,
        )
        .bind(
          inviteId,
          weddingId,
          guestId,
          tokenHash,
          encrypted.ciphertext,
          encrypted.iv,
          expiresAt ?? null,
          guestId,
          weddingId,
        ),
    );

    try {
      const batchRes = await runAtomicBatch(db, statements);
      const tokenInsertRes = batchRes[batchRes.length - 1];
      if ((tokenInsertRes?.meta.changes ?? 0) === 0) {
        const latest = await db
          .prepare("SELECT purged_at FROM weddings WHERE id = ?")
          .bind(weddingId)
          .first<{ purged_at: string | null }>();
        if (!latest || latest.purged_at !== null) {
          return {
            ok: false,
            status: 410,
            error: "WEDDING_PURGED",
            message: "Wedding was purged or guest is no longer active",
          };
        }
        return {
          ok: false,
          status: 410,
          error: "WEDDING_EXPIRED",
          message: "Wedding expired before token could be issued",
        };
      }

      await recordAuditEvent(db, {
        actorId,
        weddingId,
        eventType: mode === "reissue" ? "invite.reissued" : "invite.issued",
        metadata: { inviteId, guestId },
      });

      return {
        ok: true,
        invite: {
          inviteId,
          inviteUrl: buildInviteUrl(env.PUBLIC_INVITE_ORIGIN, rawToken),
          expiresAt: expiresAt ?? null,
        },
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes("UNIQUE") && mode === "reissue" && attempt === 0) {
        continue;
      }
      if (msg.includes("UNIQUE") && mode === "issue") {
        return {
          ok: false,
          status: 409,
          error: "ACTIVE_INVITE_EXISTS",
          message: "Concurrent active invite already exists for this guest",
        };
      }
      throw err;
    }
  }

  return {
    ok: false,
    status: 409,
    error: "CONCURRENT_ROTATION_CONFLICT",
    message: "Concurrent token rotation conflict; please retry",
  };
}

export async function revokeInviteToken(
  db: D1Database,
  weddingId: string,
  inviteId: string,
  actorId: string,
): Promise<boolean> {
  const existing = await db
    .prepare("SELECT id FROM invitation_tokens WHERE id = ? AND wedding_id = ?")
    .bind(inviteId, weddingId)
    .first<{ id: string }>();

  if (!existing) return false;

  const revokeRes = await db
    .prepare(
      `UPDATE invitation_tokens
       SET revoked_at = ?
       WHERE id = ? AND wedding_id = ?
         AND EXISTS (SELECT 1 FROM weddings WHERE id = ? AND purged_at IS NULL)`,
    )
    .bind(new Date().toISOString(), inviteId, weddingId, weddingId)
    .run();

  if ((revokeRes.meta.changes ?? 0) === 0) return false;

  await recordAuditEvent(db, {
    actorId,
    weddingId,
    eventType: "invite.revoked",
    metadata: { inviteId },
  });

  return true;
}

/**
 * Reveal copyable link ONLY for an active, non-revoked, non-expired invite belonging to an active guest.
 */
export async function revealInviteLink(
  db: D1Database,
  env: Env,
  weddingId: string,
  inviteId: string,
  actorId: string,
): Promise<{ inviteId: string; inviteUrl: string } | null> {
  const row = await db
    .prepare(
      `SELECT t.id, t.token_ciphertext, t.token_iv
       FROM invitation_tokens t
       JOIN guests g ON g.id = t.guest_id AND g.wedding_id = t.wedding_id
       JOIN weddings w ON w.id = t.wedding_id
       WHERE t.id = ?
         AND t.wedding_id = ?
         AND t.revoked_at IS NULL
         AND (t.expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', t.expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         AND g.active = 1
         AND w.purged_at IS NULL
         AND (w.expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', w.expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`,
    )
    .bind(inviteId, weddingId)
    .first<{ id: string; token_ciphertext: string | null; token_iv: string | null }>();

  if (!row || !row.token_ciphertext || !row.token_iv) {
    return null;
  }

  const rawToken = await decryptToken(row.token_ciphertext, row.token_iv, env.TOKEN_ENCRYPTION_KEY);

  await recordAuditEvent(db, {
    actorId,
    weddingId,
    eventType: "invite.link_revealed",
    metadata: { inviteId },
  });

  return {
    inviteId: row.id,
    inviteUrl: buildInviteUrl(env.PUBLIC_INVITE_ORIGIN, rawToken),
  };
}
