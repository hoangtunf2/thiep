import { describe, it, expect } from "vitest";
import { env } from "cloudflare:workers";

type D1Migration = { name: string; queries: string[] };

describe("Migration Upgrade — Valid V1 Schema Data (Multiple Active Tokens) to 0002 & 0003", () => {
  it("upgrades V1 DB with 2 unrevoked tokens per guest cleanly, preserving latest RSVP, wishes, and guest_import_items", async () => {
    const testEnv = env as Env & { TEST_MIGRATIONS: D1Migration[] };
    const db = testEnv.DB;

    // Reset isolated test DB to completely empty state in child-first order (respecting D1 FK enforcement)
    const dropOrder = [
      "rsvp_requests",
      "rsvps",
      "wishes",
      "delivery_jobs",
      "guest_import_items",
      "guest_imports",
      "invitation_tokens",
      "invitations",
      "guest_events",
      "guests",
      "wedding_media_blobs",
      "media_assets",
      "publication_revisions",
      "wedding_events",
      "wedding_members",
      "audit_events",
      "weddings",
      "admin_sessions",
      "studio_users",
      "rate_limit_buckets",
      "d1_migrations",
    ];
    for (const tbl of dropOrder) {
      await db.prepare(`DROP TABLE IF EXISTS "${tbl}"`).run();
    }

    const m0001 = testEnv.TEST_MIGRATIONS.find((m) => m.name.includes("0001_init"))!;
    const m0002 = testEnv.TEST_MIGRATIONS.find((m) => m.name.includes("0002_dot_review_fixes"))!;
    const m0003 = testEnv.TEST_MIGRATIONS.find((m) => m.name.includes("0003_dot_review_round2"))!;
    expect(m0001).toBeDefined();
    expect(m0002).toBeDefined();
    expect(m0003).toBeDefined();

    // 1. Apply 0001_init.sql (V1 schema)
    for (const sql of m0001.queries) {
      await db.prepare(sql).run();
    }

    // 2. Seed valid V1 data including TWO unrevoked active tokens for the same guest
    await db
      .prepare(
        `INSERT INTO weddings (id, studio_id, slug, title, bride_name, groom_name, status)
         VALUES ('wed_v1', 'st_1', 'v1-upgrade-slug', 'V1 Couple', 'A', 'B', 'published')`,
      )
      .run();
    await db
      .prepare(
        `INSERT INTO wedding_events (id, wedding_id, slug, side, title, local_datetime, timezone, venue)
         VALUES ('evt_v1', 'wed_v1', 'main', 'both', 'Tiệc', '2027-05-30T11:00:00', 'Asia/Ho_Chi_Minh', 'Venue')`,
      )
      .run();
    await db
      .prepare(
        `INSERT INTO guests (id, wedding_id, display_name, salutation, party_size_limit, active)
         VALUES ('gst_v1', 'wed_v1', 'Khách V1', 'Thân mời', 2, 1)`,
      )
      .run();
    await db
      .prepare("INSERT INTO guest_events (guest_id, event_id, wedding_id) VALUES ('gst_v1', 'evt_v1', 'wed_v1')")
      .run();

    // Two unrevoked tokens for the same guest (valid under V1!)
    await db
      .prepare(
        `INSERT INTO invitation_tokens (id, wedding_id, guest_id, token_hash, created_at)
         VALUES ('inv_v1_old', 'wed_v1', 'gst_v1', 'hash_old_0001', '2026-12-01T10:00:00.000Z')`,
      )
      .run();
    await db
      .prepare(
        `INSERT INTO invitation_tokens (id, wedding_id, guest_id, token_hash, created_at)
         VALUES ('inv_v1_new', 'wed_v1', 'gst_v1', 'hash_new_0002', '2026-12-02T10:00:00.000Z')`,
      )
      .run();

    // RSVPs on both V1 tokens (newer RSVP on inv_v1_new must win)
    await db
      .prepare(
        `INSERT INTO rsvps (id, invite_id, wedding_id, event_id, status, party_size, updated_at)
         VALUES ('rsv_old', 'inv_v1_old', 'wed_v1', 'evt_v1', 'attending', 2, '2026-12-01T12:00:00.000Z')`,
      )
      .run();
    await db
      .prepare(
        `INSERT INTO rsvps (id, invite_id, wedding_id, event_id, status, party_size, updated_at)
         VALUES ('rsv_new', 'inv_v1_new', 'wed_v1', 'evt_v1', 'declined', 0, '2026-12-02T12:00:00.000Z')`,
      )
      .run();

    // V1 Wish on old token
    await db
      .prepare(
        `INSERT INTO wishes (id, invite_id, wedding_id, message, moderation_status, idempotency_key)
         VALUES ('wsh_v1', 'inv_v1_old', 'wed_v1', 'Chúc hạnh phúc V1', 'private', 'inv_v1_old:req-1')`,
      )
      .run();

    // V1 guest_imports with result_json.inviteIds
    await db
      .prepare(
        `INSERT INTO guest_imports (id, wedding_id, status, counts_json, errors_json, result_json, idempotency_key)
         VALUES ('imp_v1', 'wed_v1', 'committed', '{"created":1}', '[]', '{"inviteIds":["inv_v1_new"]}', 'imp-v1-key')`,
      )
      .run();

    // 3. Apply 0002 & 0003 migrations cleanly on top of live V1 data
    for (const sql of m0002.queries) {
      await db.prepare(sql).run();
    }
    for (const sql of m0003.queries) {
      await db.prepare(sql).run();
    }

    // 4. Verify deterministic upgrade invariants
    const tokens = await db
      .prepare("SELECT id, revoked_at FROM invitation_tokens WHERE wedding_id = 'wed_v1' ORDER BY created_at ASC")
      .all<{ id: string; revoked_at: string | null }>();
    expect(tokens.results).toHaveLength(2); // Neither row deleted!
    expect(tokens.results[0]!.id).toBe("inv_v1_old");
    expect(tokens.results[0]!.revoked_at).not.toBeNull(); // Older token deterministically revoked
    expect(tokens.results[1]!.id).toBe("inv_v1_new");
    expect(tokens.results[1]!.revoked_at).toBeNull(); // Newest token kept active

    // Latest RSVP preserved on guest_id
    const rsvps = await db
      .prepare("SELECT id, guest_id, status, party_size FROM rsvps WHERE wedding_id = 'wed_v1'")
      .all<{ id: string; guest_id: string; status: string; party_size: number }>();
    expect(rsvps.results).toHaveLength(1);
    expect(rsvps.results[0]).toEqual({
      id: "rsv_new",
      guest_id: "gst_v1",
      status: "declined",
      party_size: 0,
    });

    // Wish preserved with guest_id backfilled
    const wishes = await db
      .prepare("SELECT id, guest_id, message FROM wishes WHERE wedding_id = 'wed_v1'")
      .all<{ id: string; guest_id: string; message: string }>();
    expect(wishes.results).toHaveLength(1);
    expect(wishes.results[0]!.guest_id).toBe("gst_v1");

    // guest_import_items backfilled from V1 result_json.inviteIds
    const items = await db
      .prepare("SELECT import_id, guest_id, invite_id FROM guest_import_items WHERE import_id = 'imp_v1'")
      .all<{ import_id: string; guest_id: string; invite_id: string }>();
    expect(items.results).toHaveLength(1);
    expect(items.results[0]).toEqual({
      import_id: "imp_v1",
      guest_id: "gst_v1",
      invite_id: "inv_v1_new",
    });
  });
});
