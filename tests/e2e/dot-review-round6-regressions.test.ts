import { describe, expect, it } from "vitest";
import { env, exports } from "cloudflare:workers";
import { createApp } from "../../src/worker";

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

async function setupTwoEventWedding(slug: string) {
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
    { slug, title: `Wedding ${slug}`, brideName: "Minh Anh", groomName: "Hoàng Nam" },
    token,
  );
  expect(wRes.status).toBe(201);
  const weddingId = wRes.data.wedding.id as string;

  const evtA = await call(
    "POST",
    `/admin/weddings/${weddingId}/events`,
    {
      slug: "event-a",
      side: "groom",
      title: "Tiệc Riêng A",
      localDatetime: "2027-06-15T10:00:00",
      timezone: "Asia/Ho_Chi_Minh",
      venue: "Sảnh Riêng A",
    },
    token,
  );
  expect(evtA.status).toBe(201);
  const eventAId = evtA.data.event.id as string;

  const evtB = await call(
    "POST",
    `/admin/weddings/${weddingId}/events`,
    {
      slug: "event-b",
      side: "both",
      title: "Tiệc Chung B",
      localDatetime: "2027-06-15T18:00:00",
      timezone: "Asia/Ho_Chi_Minh",
      venue: "Sảnh Chung B",
    },
    token,
  );
  expect(evtB.status).toBe(201);
  const eventBId = evtB.data.event.id as string;

  const pub = await call("POST", `/admin/weddings/${weddingId}/publish`, undefined, token);
  expect(pub.status).toBe(200);

  const csv = [
    "display_name,salutation,party_size_limit,event_slugs",
    "Khách Hai Sự Kiện,Thân mời,2,event-a|event-b",
  ].join("\n");

  const imp = await call(
    "POST",
    `/admin/weddings/${weddingId}/import/commit`,
    { csv, idempotencyKey: `r6-${slug}` },
    token,
  );
  expect(imp.status).toBe(201);
  const invite = imp.data.invites[0] as { inviteId: string; guestId: string; inviteUrl: string };
  const guestToken = invite.inviteUrl.split("/i/")[1]!;

  // Seed RSVPs for BOTH events A and B so we also verify RSVP filtering
  const rsvpA = await call("POST", "/public/rsvp", {
    token: guestToken,
    eventId: eventAId,
    status: "attending",
    partySize: 2,
    requestId: `req-a-${slug}`,
  });
  expect(rsvpA.status).toBe(200);

  const rsvpB = await call("POST", "/public/rsvp", {
    token: guestToken,
    eventId: eventBId,
    status: "attending",
    partySize: 1,
    requestId: `req-b-${slug}`,
  });
  expect(rsvpB.status).toBe(200);

  return { token, weddingId, eventAId, eventBId, guestId: invite.guestId, guestToken };
}

function pauseBeforeAll(
  baseDb: D1Database,
  match: (sql: string) => boolean,
  hook: () => Promise<void>,
): D1Database {
  return new Proxy(baseDb, {
    get(target, prop) {
      if (prop === "prepare") {
        return (sql: string) => {
          const stmt = baseDb.prepare(sql);
          if (!match(sql)) return stmt;
          return new Proxy(stmt, {
            get(t, p) {
              if (p === "bind") {
                return (...args: unknown[]) => {
                  const bound = stmt.bind(...args);
                  return new Proxy(bound, {
                    get(bt, bp) {
                      if (bp === "all") {
                        return async () => {
                          await hook();
                          return bound.all();
                        };
                      }
                      const bv = Reflect.get(bt, bp, bt);
                      return typeof bv === "function" ? bv.bind(bt) : bv;
                    },
                  });
                };
              }
              const tv = Reflect.get(t, p, t);
              return typeof tv === "function" ? tv.bind(t) : tv;
            },
          });
        };
      }
      const val = Reflect.get(target, prop, target);
      return typeof val === "function" ? val.bind(target) : val;
    },
  });
}

describe("Dot Round 6 direct regressions — in-flight guest_events scope revocation", () => {
  it("R6 in-flight resolve omits revoked event A and its RSVP when admin removes guest_events(A) before final RSVP read", async () => {
    const s = await setupTwoEventWedding("r6-revoke-event-a");
    let injected = false;

    const wrapped = pauseBeforeAll(
      db,
      (sql) => sql.includes("SELECT event_id, status, party_size, updated_at"),
      async () => {
        injected = true;
        await db
          .prepare("DELETE FROM guest_events WHERE wedding_id = ? AND guest_id = ? AND event_id = ?")
          .bind(s.weddingId, s.guestId, s.eventAId)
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
    const bodyText = await res.text();
    const data = JSON.parse(bodyText);

    expect(injected).toBe(true);
    expect(res.status).toBe(200);

    // Must NOT leak event A anywhere (neither in events, nor in rsvps, nor in raw body)
    expect(bodyText).not.toContain(s.eventAId);
    expect(bodyText).not.toContain("Tiệc Riêng A");
    expect(bodyText).not.toContain("Sảnh Riêng A");

    // Must return ONLY event B and RSVP for event B
    expect(data.wedding.events.map((e: { id: string }) => e.id)).toEqual([s.eventBId]);
    expect(data.guest.rsvps.map((r: { eventId: string }) => r.eventId)).toEqual([s.eventBId]);
  });

  it("R6 in-flight resolve returns 404 with 0 PII when admin removes ALL guest_events (A and B) before final RSVP read", async () => {
    const s = await setupTwoEventWedding("r6-revoke-all-events");
    let injected = false;

    const wrapped = pauseBeforeAll(
      db,
      (sql) => sql.includes("SELECT event_id, status, party_size, updated_at"),
      async () => {
        injected = true;
        await db
          .prepare("DELETE FROM guest_events WHERE wedding_id = ? AND guest_id = ?")
          .bind(s.weddingId, s.guestId)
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
    const bodyText = await res.text();

    expect(injected).toBe(true);
    expect(res.status).toBe(404);
    expect(bodyText).not.toContain("Khách Hai Sự Kiện");
    expect(bodyText).not.toContain(s.eventAId);
    expect(bodyText).not.toContain(s.eventBId);
  });
});
