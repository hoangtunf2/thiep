import { describe, expect, it } from "vitest";
import { env, exports } from "cloudflare:workers";
import { createApp } from "../../src/worker";
import { runLifecycleCleanup } from "../../src/security/rate-limit";

const db = (env as Env).DB;
const BASE = "http://127.0.0.1:8787/api/v1";
const BOOTSTRAP_KEY = "test-bootstrap-key-0123456789";

async function call(
  method: string,
  path: string,
  body?: unknown,
  token?: string,
  extra: Record<string, string> = {},
) {
  const r = await exports.default.fetch(BASE + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...extra,
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await r.text();
  let data: any = text;
  try {
    data = JSON.parse(text);
  } catch {}
  return { status: r.status, data, headers: r.headers };
}

async function setupSeededWedding(slug: string) {
  const email = `${slug}@example.com`;
  const password = "Password123!";
  await call(
    "POST",
    "/admin/auth/bootstrap",
    { email, password, displayName: `Studio ${slug}` },
    undefined,
    { "X-Bootstrap-Key": BOOTSTRAP_KEY },
  );
  const login = await call("POST", "/admin/auth/login", { email, password });
  const token = login.data.token as string;
  const wRes = await call(
    "POST",
    "/admin/weddings",
    { slug, title: `Tiệc ${slug}`, brideName: "Minh Anh", groomName: "Hoàng Nam" },
    token,
  );
  expect(wRes.status).toBe(201);
  const weddingId = wRes.data.wedding.id as string;

  const evtRes = await call(
    "POST",
    `/admin/weddings/${weddingId}/events`,
    {
      slug: "event-a",
      side: "both",
      title: "Tiệc Cưới Chính",
      localDatetime: "2027-06-15T11:00:00",
      timezone: "Asia/Ho_Chi_Minh",
      venue: "Trung tâm Mẫu",
    },
    token,
  );
  expect(evtRes.status).toBe(201);

  const medRes = await call(
    "POST",
    `/admin/weddings/${weddingId}/media`,
    {
      objectKey: `weddings/${weddingId}/hero.jpg`,
      url: `/assets/${weddingId}/hero.jpg`,
      alt: "Ảnh bìa mẫu",
      visibility: "public",
    },
    token,
  );
  expect(medRes.status).toBe(201);

  const pub = await call("POST", `/admin/weddings/${weddingId}/publish`, undefined, token);
  expect(pub.status).toBe(200);

  const csv = "display_name,salutation,party_size_limit,event_slugs\nKhách R5,Thân mời,2,event-a";
  const imp = await call(
    "POST",
    `/admin/weddings/${weddingId}/import/commit`,
    { csv, idempotencyKey: `r5-reg-${slug}` },
    token,
  );
  expect(imp.status).toBe(201);
  const invite = imp.data.invites[0] as { inviteId: string; inviteUrl: string };
  const guestToken = invite.inviteUrl.split("/i/")[1]!;

  return { token, weddingId, inviteId: invite.inviteId, guestToken };
}

function pauseBefore(
  baseDb: D1Database,
  match: (sql: string) => boolean,
  method: "run" | "all",
  hook: () => Promise<void>,
): D1Database {
  return new Proxy(baseDb, {
    get(target, prop, receiver) {
      if (prop === "prepare") {
        return (sql: string) => {
          const stmt = baseDb.prepare(sql);
          if (!match(sql)) return stmt;
          return new Proxy(stmt, {
            get(t, p, r) {
              if (p === "bind") {
                return (...args: unknown[]) => {
                  const bound = stmt.bind(...args);
                  return new Proxy(bound, {
                    get(bt, bp, br) {
                      if (bp === method) {
                        return async () => {
                          await hook();
                          return bound[method]();
                        };
                      }
                      return Reflect.get(bt, bp, br);
                    },
                  });
                };
              }
              return Reflect.get(t, p, r);
            },
          });
        };
      }
      return Reflect.get(target, prop, receiver);
    },
  });
}

describe("Dot Round 5 direct regressions (staged purge, PII scrub, in-flight guards)", () => {
  it("Stage 1 archive purge -> Stage 2 expiry full wipe scrubs slug/audit/events/revisions/media and is idempotent", async () => {
    const slug = "r5-reg-lan-minh-staged";
    const s = await setupSeededWedding(slug);

    // Verify new wedding.created audit no longer stores slug PII
    const createdAudit = await db
      .prepare("SELECT metadata_minimal FROM audit_events WHERE wedding_id = ? AND event_type = 'wedding.created'")
      .bind(s.weddingId)
      .first<{ metadata_minimal: string }>();
    expect(createdAudit?.metadata_minimal).not.toContain(slug);

    // Simulate legacy pre-R5 audit row that DID store slug PII to verify Stage 2 scrubs it
    await db
      .prepare("UPDATE audit_events SET metadata_minimal = ? WHERE wedding_id = ? AND event_type = 'wedding.created'")
      .bind(JSON.stringify({ slug }), s.weddingId)
      .run();

    // Stage 1: Archive past retention while expires_at is still in future
    await db
      .prepare("UPDATE weddings SET status = 'archived', updated_at = '2020-01-01T00:00:00.000Z', retention_days = 7 WHERE id = ?")
      .bind(s.weddingId)
      .run();

    const stage1 = await runLifecycleCleanup(db, { weddingId: s.weddingId });
    expect(stage1.purgedArchivedWeddings).toBe(1);
    expect(stage1.purgedExpiredWeddings).toBe(0);

    const afterStage1 = await db
      .prepare("SELECT purged_at, full_purged_at, title FROM weddings WHERE id = ?")
      .bind(s.weddingId)
      .first<{ purged_at: string | null; full_purged_at: string | null; title: string }>();
    expect(afterStage1?.purged_at).not.toBeNull();
    expect(afterStage1?.full_purged_at).toBeNull();
    expect(afterStage1?.title).toBe(`Tiệc ${slug}`);

    // Stage 2: Wedding expires_at passes -> full wipe must run despite purged_at already being set
    await db
      .prepare("UPDATE weddings SET expires_at = '2020-01-02T00:00:00.000Z' WHERE id = ?")
      .bind(s.weddingId)
      .run();

    const stage2 = await runLifecycleCleanup(db, { weddingId: s.weddingId });
    expect(stage2.purgedExpiredWeddings).toBe(1);
    expect(stage2.purgedArchivedWeddings).toBe(0);

    const afterStage2 = await db
      .prepare("SELECT slug, title, bride_name, groom_name, published_revision_id, purged_at, full_purged_at FROM weddings WHERE id = ?")
      .bind(s.weddingId)
      .first<{
        slug: string;
        title: string;
        bride_name: string;
        groom_name: string;
        published_revision_id: string | null;
        purged_at: string | null;
        full_purged_at: string | null;
      }>();
    expect(afterStage2?.slug).toMatch(/^purged-/);
    expect(afterStage2?.slug).not.toContain("lan-minh");
    expect(afterStage2?.title).toBe("[PURGED]");
    expect(afterStage2?.bride_name).toBe("[PURGED]");
    expect(afterStage2?.groom_name).toBe("[PURGED]");
    expect(afterStage2?.published_revision_id).toBeNull();
    expect(afterStage2?.purged_at).not.toBeNull();
    expect(afterStage2?.full_purged_at).not.toBeNull();

    const [evCount, revCount, medCount, auditAfter] = await Promise.all([
      db.prepare("SELECT COUNT(*) n FROM wedding_events WHERE wedding_id = ?").bind(s.weddingId).first<{ n: number }>(),
      db.prepare("SELECT COUNT(*) n FROM publication_revisions WHERE wedding_id = ?").bind(s.weddingId).first<{ n: number }>(),
      db.prepare("SELECT COUNT(*) n FROM media_assets WHERE wedding_id = ?").bind(s.weddingId).first<{ n: number }>(),
      db.prepare("SELECT metadata_minimal FROM audit_events WHERE wedding_id = ? AND event_type = 'wedding.created'").bind(s.weddingId).first<{ metadata_minimal: string }>(),
    ]);
    expect(evCount?.n).toBe(0);
    expect(revCount?.n).toBe(0);
    expect(medCount?.n).toBe(0);
    expect(auditAfter?.metadata_minimal).not.toContain(slug);

    // Repeated cleanup must be a clean no-op
    const stage3 = await runLifecycleCleanup(db, { weddingId: s.weddingId });
    expect(stage3.purgedExpiredWeddings).toBe(0);
    expect(stage3.purgedArchivedWeddings).toBe(0);
  });

  it("Expiry BEFORE archive runs full wipe directly and blocks subsequent archive-stage re-purge", async () => {
    const s = await setupSeededWedding("r5-reg-expire-first");
    await db
      .prepare("UPDATE weddings SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?")
      .bind(s.weddingId)
      .run();

    const first = await runLifecycleCleanup(db, { weddingId: s.weddingId });
    expect(first.purgedExpiredWeddings).toBe(1);
    expect(first.purgedArchivedWeddings).toBe(0);

    // Even if updated_at is backdated past retention_days, Stage 1 does not re-run because purged_at is set
    await db
      .prepare("UPDATE weddings SET updated_at = '2020-01-01T00:00:00.000Z', retention_days = 1 WHERE id = ?")
      .bind(s.weddingId)
      .run();
    const second = await runLifecycleCleanup(db, { weddingId: s.weddingId });
    expect(second.purgedExpiredWeddings).toBe(0);
    expect(second.purgedArchivedWeddings).toBe(0);
  });

  it("Stage 2 batch failure rolls back cleanly and a subsequent retry completes full wipe", async () => {
    const s = await setupSeededWedding("r5-reg-stage2-retry");
    // Complete Stage 1 first
    await db
      .prepare("UPDATE weddings SET status = 'archived', updated_at = '2020-01-01T00:00:00.000Z', retention_days = 7 WHERE id = ?")
      .bind(s.weddingId)
      .run();
    const stage1 = await runLifecycleCleanup(db, { weddingId: s.weddingId });
    expect(stage1.purgedArchivedWeddings).toBe(1);

    // Expire wedding
    await db
      .prepare("UPDATE weddings SET expires_at = '2020-01-02T00:00:00.000Z' WHERE id = ?")
      .bind(s.weddingId)
      .run();

    // Inject transient batch failure on Stage 2
    const failingDb = new Proxy(db, {
      get(target, prop) {
        if (prop === "batch") {
          return async () => {
            throw new Error("Simulated transient D1 batch failure");
          };
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === "function" ? value.bind(target) : value;
      },
    });
    await expect(runLifecycleCleanup(failingDb, { weddingId: s.weddingId })).rejects.toThrow(
      "Simulated transient D1 batch failure",
    );

    // Verify full_purged_at is still NULL and events/revisions intact after failed batch
    const afterFail = await db
      .prepare("SELECT full_purged_at FROM weddings WHERE id = ?")
      .bind(s.weddingId)
      .first<{ full_purged_at: string | null }>();
    expect(afterFail?.full_purged_at).toBeNull();

    // Retry succeeds completely
    const retry = await runLifecycleCleanup(db, { weddingId: s.weddingId });
    expect(retry.purgedExpiredWeddings).toBe(1);

    const afterRetry = await db
      .prepare("SELECT full_purged_at, title FROM weddings WHERE id = ?")
      .bind(s.weddingId)
      .first<{ full_purged_at: string | null; title: string }>();
    expect(afterRetry?.full_purged_at).not.toBeNull();
    expect(afterRetry?.title).toBe("[PURGED]");
  });

  it("Concurrent expiry extension prevents cleanup from wiping an extended wedding", async () => {
    const s = await setupSeededWedding("r5-reg-extend-safe");
    const ext = await call(
      "PATCH",
      `/admin/weddings/${s.weddingId}/expiry`,
      { extendDays: 10, expectedVersion: 1 },
      s.token,
    );
    expect(ext.status).toBe(200);

    const cleanup = await runLifecycleCleanup(db, { weddingId: s.weddingId });
    expect(cleanup.purgedExpiredWeddings).toBe(0);

    const row = await db
      .prepare("SELECT title, full_purged_at, expiry_version FROM weddings WHERE id = ?")
      .bind(s.weddingId)
      .first<{ title: string; full_purged_at: string | null; expiry_version: number }>();
    expect(row?.title).toBe("Tiệc r5-reg-extend-safe");
    expect(row?.full_purged_at).toBeNull();
    expect(row?.expiry_version).toBe(2);
  });

  it("PATCH on expired wedding rejects mixed content+status='archived' edit (410) while allowing archive-only status transition", async () => {
    const s = await setupSeededWedding("r5-reg-mixed-patch");
    await db
      .prepare("UPDATE weddings SET expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?")
      .bind(s.weddingId)
      .run();

    // Sneaking title update along with status='archived' MUST fail 410
    const mixed = await call(
      "PATCH",
      `/admin/weddings/${s.weddingId}`,
      { title: "Sneak Title Edit", status: "archived" },
      s.token,
    );
    expect(mixed.status).toBe(410);
    expect(mixed.data.error).toBe("WEDDING_EXPIRED");

    // Pure archive-only transition on expired (not yet purged) wedding succeeds
    const archiveOnly = await call(
      "PATCH",
      `/admin/weddings/${s.weddingId}`,
      { status: "archived" },
      s.token,
    );
    expect(archiveOnly.status).toBe(200);
    expect(archiveOnly.data.wedding.title).toBe("Tiệc r5-reg-mixed-patch");
    expect(archiveOnly.data.wedding.status).toBe("archived");
  });

  it("In-flight public resolve returns 404 with 0 PII if token is revoked before final RSVP read", async () => {
    const s = await setupSeededWedding("r5-reg-resolve-revoke");
    let injected = false;
    const wrapped = pauseBefore(
      db,
      (sql) => sql.includes("SELECT event_id, status, party_size, updated_at"),
      "all",
      async () => {
        injected = true;
        await db
          .prepare("UPDATE invitation_tokens SET revoked_at = ? WHERE id = ?")
          .bind(new Date().toISOString(), s.inviteId)
          .run();
      },
    );

    const res = await createApp().request(
      BASE + "/public/invitation/resolve",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: s.guestToken }),
      },
      { ...env, DB: wrapped },
    );
    const body = await res.text();
    expect(injected).toBe(true);
    expect(res.status).toBe(404);
    expect(body).not.toContain("Khách R5");
  });
});
