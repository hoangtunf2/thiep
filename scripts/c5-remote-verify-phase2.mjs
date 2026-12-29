/**
 * Gate C5 Phase 2 — Remote Multi-Tenant Isolation, A/B Expiry & Post-Real-Cron Verification
 *
 * - Strictly 100% synthetic dummy data (example.invalid, fake names).
 * - Never prints passwords, secrets, session tokens, or guest raw tokens to stdout/logs.
 * - Reads local test credentials from gitignored `.env.preview.local` (or process.env).
 */
import fs from "node:fs";
import path from "node:path";

const BASE_URL = (process.env.PREVIEW_BASE_URL || "https://wedding-core-preview.wedding-core.workers.dev").replace(/\/+$/, "");
const PHASE = process.argv.includes("--post-cron") ? "post-cron" : "setup-and-deadline";
const STATE_FILE = process.env.C5_STATE_FILE || "";

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  for (const rawLine of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return out;
}

const localEnv = loadEnvFile(path.resolve(process.cwd(), ".env.preview.local"));
const getCfg = (k) => process.env[k] || localEnv[k] || "";

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
}

async function req(method, urlPath, body, headers = {}) {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers: {
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, headers: res.headers, text, json };
}

async function getCloudflareNowMs() {
  const res = await fetch(`${BASE_URL}/health`);
  const dateHdr = res.headers.get("date");
  assert(dateHdr, "Missing Date header from Cloudflare edge");
  return Date.parse(dateHdr);
}

async function loginAdmin(email, password) {
  const r = await req("POST", "/api/v1/admin/auth/login", { email, password });
  assert(r.status === 200 && typeof r.json?.token === "string", `Login failed for ${email}: HTTP ${r.status}`);
  const me = await req("GET", "/api/v1/admin/auth/me", undefined, { Authorization: `Bearer ${r.json.token}` });
  assert(me.status === 200 && me.json?.user?.email === email, `/me failed for ${email}: HTTP ${me.status}`);
  return { token: r.json.token, userId: me.json.user.id };
}

async function seedWedding(authHeader, label, slugPrefix) {
  const suffix = crypto.randomUUID().slice(0, 6);
  const slug = `${slugPrefix}-${suffix}`;

  const wRes = await req(
    "POST",
    "/api/v1/admin/weddings",
    {
      slug,
      title: `Thiệp Cưới Giả ${label}`,
      brideName: `Cô Dâu ${label}`,
      groomName: `Chú Rể ${label}`,
      timezone: "Asia/Ho_Chi_Minh",
      templateId: "ivory",
      templateVersion: "1",
    },
    authHeader,
  );
  assert(wRes.status === 201, `Create wedding ${label} failed: ${wRes.status} ${wRes.text}`);
  const weddingId = wRes.json.wedding.id;

  const evt1 = await req(
    "POST",
    `/api/v1/admin/weddings/${weddingId}/events`,
    {
      slug: "tiec-chinh",
      side: "both",
      title: `Tiệc Chính ${label}`,
      localDatetime: "2027-09-15T18:00:00",
      timezone: "Asia/Ho_Chi_Minh",
      venue: `Trung Tâm Mẫu ${label}`,
    },
    authHeader,
  );
  assert(evt1.status === 201, `Create event for ${label} failed: ${evt1.status}`);
  const eventId = evt1.json.event.id;

  const med = await req(
    "POST",
    `/api/v1/admin/weddings/${weddingId}/media`,
    {
      objectKey: `weddings/${weddingId}/hero-sample.jpg`,
      url: `/assets/${weddingId}/hero-sample.jpg`,
      alt: `Ảnh mẫu ${label}`,
      visibility: "public",
    },
    authHeader,
  );
  assert(med.status === 201, `Create media for ${label} failed: ${med.status}`);

  const pub = await req("POST", `/api/v1/admin/weddings/${weddingId}/publish`, undefined, authHeader);
  assert(pub.status === 200, `Publish ${label} failed: ${pub.status} ${pub.text}`);

  const csv = [
    "display_name,salutation,party_size_limit,event_slugs",
    `Khách ${label} Một,Thân mời,2,tiec-chinh`,
    `Khách ${label} Hai,Kính mời,3,tiec-chinh`,
  ].join("\n");
  const imp = await req(
    "POST",
    `/api/v1/admin/weddings/${weddingId}/import/commit`,
    { csv, idempotencyKey: `c5-p2-${slug}` },
    authHeader,
  );
  assert(imp.status === 201 && imp.json.invites.length === 2, `Import ${label} failed: ${imp.status}`);
  const invite1 = imp.json.invites[0];
  const guestToken1 = invite1.inviteUrl.split("/i/")[1];
  assert(guestToken1 && guestToken1.length >= 32, `Invalid token for ${label}`);

  // Seed initial RSVP + Wish while active
  const rsvp = await req("POST", "/api/v1/public/rsvp", {
    token: guestToken1,
    eventId,
    status: "attending",
    partySize: 2,
    requestId: `c5-p2-rsvp-init-${slug}`,
  });
  assert(rsvp.status === 200, `Initial RSVP for ${label} failed: ${rsvp.status}`);

  const wish = await req("POST", "/api/v1/public/wishes", {
    token: guestToken1,
    message: `Lời chúc mẫu ${label}`,
    requestId: `c5-p2-wish-init-${slug}`,
  });
  assert(wish.status === 201, `Initial wish for ${label} failed: ${wish.status}`);

  return { weddingId, slug, eventId, inviteId: invite1.inviteId, guestToken1 };
}

async function runSetupAndDeadline() {
  const bootstrapKey = getCfg("BOOTSTRAP_ADMIN_KEY");
  const emailA = getCfg("PREVIEW_ADMIN_A_EMAIL");
  const passA = getCfg("PREVIEW_ADMIN_A_PASSWORD");
  const emailB = getCfg("PREVIEW_ADMIN_B_EMAIL");
  const passB = getCfg("PREVIEW_ADMIN_B_PASSWORD");

  assert(emailA && passA && emailB && passB, "Missing PREVIEW_ADMIN_A/B credentials in .env.preview.local");

  // 1. Bootstrap Tenant A (if bootstrap key provided) + verify auto-lock
  if (bootstrapKey) {
    let bootA = null;
    for (let attempt = 1; attempt <= 5; attempt++) {
      bootA = await req(
        "POST",
        "/api/v1/admin/auth/bootstrap",
        { email: emailA, password: passA, displayName: "Studio Tenant A (Synthetic)" },
        { "X-Bootstrap-Key": bootstrapKey },
      );
      if (bootA.status === 201) break;
      if (bootA.status === 403 && bootA.json?.error === "FORBIDDEN" && attempt < 5) {
        await new Promise((r) => setTimeout(r, 3000));
        continue;
      }
      break;
    }
    assert(bootA && bootA.status === 201, `Bootstrap Tenant A failed: HTTP ${bootA?.status} ${bootA?.text}`);

    const bootLocked = await req(
      "POST",
      "/api/v1/admin/auth/bootstrap",
      { email: "blocked-extra@example.invalid", password: "Password123!", displayName: "Blocked" },
      { "X-Bootstrap-Key": bootstrapKey },
    );
    assert(bootLocked.status === 403, `Expected 403 bootstrap auto-lock, got ${bootLocked.status}`);
    console.log("[PASS] Bootstrap Tenant A (201) + auto-lock verified (2nd attempt=403)");
  }

  // 2. Login Tenant A + provision independent Tenant B via authenticated POST /admin/auth/users
  const sessionA1 = await loginAdmin(emailA, passA);
  const authA = { Authorization: `Bearer ${sessionA1.token}` };

  const createB = await req(
    "POST",
    "/api/v1/admin/auth/users",
    { email: emailB, password: passB, displayName: "Studio Tenant B (Synthetic)", role: "studio_admin" },
    authA,
  );
  assert(createB.status === 201 || createB.status === 409, `Create Tenant B failed: HTTP ${createB.status}`);
  console.log(`[PASS] Tenant B provisioned via authenticated /admin/auth/users (HTTP ${createB.status})`);

  // 3. Prove repeatable safe re-login for BOTH Tenant A and Tenant B after bootstrap lock
  const sessionA = await loginAdmin(emailA, passA);
  const sessionB = await loginAdmin(emailB, passB);
  const headersA = { Authorization: `Bearer ${sessionA.token}` };
  const headersB = { Authorization: `Bearer ${sessionB.token}` };
  console.log("[PASS] Repeatable safe admin re-login verified for BOTH Tenant A and Tenant B (credentials stored only in gitignored .env.preview.local)");

  // 4. Tenant A creates Wedding A, Tenant B creates Wedding B
  const wedA = await seedWedding(headersA, "A", "c5-cron-a");
  const wedB = await seedWedding(headersB, "B", "c5-cron-b");
  console.log(`[PASS] Seeded Wedding A (${wedA.weddingId}, slug=${wedA.slug}) & Wedding B (${wedB.weddingId}, slug=${wedB.slug})`);

  // 5. Strict cross-tenant isolation checks on LIVE remote Worker
  const crossChecks = [
    ["Tenant A -> GET Wedding B", await req("GET", `/api/v1/admin/weddings/${wedB.weddingId}`, undefined, headersA)],
    ["Tenant A -> PATCH Wedding B", await req("PATCH", `/api/v1/admin/weddings/${wedB.weddingId}`, { title: "Cross Hack" }, headersA)],
    ["Tenant A -> POST Event on Wedding B", await req("POST", `/api/v1/admin/weddings/${wedB.weddingId}/events`, { slug: "hack", title: "Hack", localDatetime: "2027-09-15T10:00:00", venue: "X" }, headersA)],
    ["Tenant A -> GET Guests of Wedding B", await req("GET", `/api/v1/admin/weddings/${wedB.weddingId}/guests`, undefined, headersA)],
    ["Tenant A -> PATCH Expiry of Wedding B", await req("PATCH", `/api/v1/admin/weddings/${wedB.weddingId}/expiry`, { extendDays: 5 }, headersA)],
    ["Tenant A -> GET Export of Wedding B", await req("GET", `/api/v1/admin/weddings/${wedB.weddingId}/export?type=rsvps`, undefined, headersA)],
    ["Tenant A -> POST Delivery Preview of Wedding B", await req("POST", `/api/v1/admin/weddings/${wedB.weddingId}/deliveries/preview`, { inviteIds: [wedB.inviteId] }, headersA)],
    ["Tenant A -> POST Scoped Cleanup of Wedding B", await req("POST", "/api/v1/admin/auth/cleanup", { weddingId: wedB.weddingId }, headersA)],
    ["Tenant B -> GET Wedding A", await req("GET", `/api/v1/admin/weddings/${wedA.weddingId}`, undefined, headersB)],
    ["Tenant B -> PATCH Wedding A", await req("PATCH", `/api/v1/admin/weddings/${wedA.weddingId}`, { title: "Cross Hack" }, headersB)],
    ["Tenant B -> GET Guests of Wedding A", await req("GET", `/api/v1/admin/weddings/${wedA.weddingId}/guests`, undefined, headersB)],
    ["Tenant B -> PATCH Expiry of Wedding A", await req("PATCH", `/api/v1/admin/weddings/${wedA.weddingId}/expiry`, { extendDays: 5 }, headersB)],
    ["Tenant B -> GET Export of Wedding A", await req("GET", `/api/v1/admin/weddings/${wedA.weddingId}/export?type=rsvps`, undefined, headersB)],
  ];
  for (const [label, res] of crossChecks) {
    assert(res.status === 403, `Cross-tenant check failed (${label}): expected 403, got ${res.status}`);
  }
  const listA = await req("GET", "/api/v1/admin/weddings", undefined, headersA);
  const listB = await req("GET", "/api/v1/admin/weddings", undefined, headersB);
  const idsA = listA.json.weddings.map((w) => w.id);
  const idsB = listB.json.weddings.map((w) => w.id);
  assert(idsA.includes(wedA.weddingId) && !idsA.includes(wedB.weddingId), "Tenant A list leaked Wedding B");
  assert(idsB.includes(wedB.weddingId) && !idsB.includes(wedA.weddingId), "Tenant B list leaked Wedding A");
  console.log(`[PASS] Multi-tenant cross-access isolation: ${crossChecks.length}/${crossChecks.length} cross-tenant requests rejected HTTP 403 + scoped list verified`);

  // 6. Configure A (short expiry ~55s from Cloudflare UTC now) and B (extended +10d keeping old link)
  const cfNowMs = await getCloudflareNowMs();
  const shortDeadlineIso = new Date(cfNowMs + 55_000).toISOString();

  const shortenA = await req(
    "PATCH",
    `/api/v1/admin/weddings/${wedA.weddingId}/expiry`,
    { expiresAt: shortDeadlineIso, confirmShorten: true, expectedVersion: 1 },
    headersA,
  );
  assert(shortenA.status === 200 && shortenA.json.expiryVersion === 2, `Shorten A failed: HTTP ${shortenA.status} ${shortenA.text}`);

  const extendB = await req(
    "PATCH",
    `/api/v1/admin/weddings/${wedB.weddingId}/expiry`,
    { extendDays: 10, expectedVersion: 1 },
    headersB,
  );
  assert(extendB.status === 200 && extendB.json.expiryVersion === 2, `Extend B failed: HTTP ${extendB.status} ${extendB.text}`);

  // Confirm BOTH A (before deadline) and B work right now
  const preResA = await req("POST", "/api/v1/public/invitation/resolve", { token: wedA.guestToken1 });
  const preResB = await req("POST", "/api/v1/public/invitation/resolve", { token: wedB.guestToken1 });
  assert(preResA.status === 200, `Pre-deadline resolve A failed: ${preResA.status}`);
  assert(preResB.status === 200, `Pre-deadline resolve B failed: ${preResB.status}`);
  console.log(`[PASS] Configured Expiry: Wedding A expiresAt=${shortenA.json.expiresAt} (CF now=${new Date(cfNowMs).toISOString()}), Wedding B extended to ${extendB.json.expiresAt} (old link intact)`);

  // 7. Wait until Cloudflare UTC clock naturally passes Wedding A's deadline (+8s buffer)
  let currentCfMs = await getCloudflareNowMs();
  const deadlineMs = Date.parse(shortenA.json.expiresAt);
  while (currentCfMs <= deadlineMs + 5_000) {
    const waitMs = Math.min(10_000, Math.max(2_000, deadlineMs + 6_000 - currentCfMs));
    await new Promise((r) => setTimeout(r, waitMs));
    currentCfMs = await getCloudflareNowMs();
  }
  const checkedAtIso = new Date(currentCfMs).toISOString();

  // 8. Verify Wedding A is BLOCKED right at deadline (BEFORE Cron!) across resolve/open/RSVP/wish + late extend
  const [expResolveA, expOpenA, expRsvpA, expWishA, lateExtendA] = await Promise.all([
    req("POST", "/api/v1/public/invitation/resolve", { token: wedA.guestToken1 }),
    req("POST", "/api/v1/public/invitation/open", { token: wedA.guestToken1 }),
    req("POST", "/api/v1/public/rsvp", {
      token: wedA.guestToken1,
      eventId: wedA.eventId,
      status: "declined",
      partySize: 0,
      requestId: `c5-p2-late-rsvp-${crypto.randomUUID().slice(0, 8)}`,
    }),
    req("POST", "/api/v1/public/wishes", {
      token: wedA.guestToken1,
      message: "Late wish after deadline",
      requestId: `c5-p2-late-wish-${crypto.randomUUID().slice(0, 8)}`,
    }),
    req("PATCH", `/api/v1/admin/weddings/${wedA.weddingId}/expiry`, { extendDays: 5, expectedVersion: 2 }, headersA),
  ]);
  assert(expResolveA.status === 404 && !expResolveA.text.includes("Khách A"), `Expired A resolve leaked: ${expResolveA.status}`);
  assert(expOpenA.status === 404, `Expired A open not blocked: ${expOpenA.status}`);
  assert(expRsvpA.status === 404, `Expired A RSVP not blocked: ${expRsvpA.status}`);
  assert(expWishA.status === 404, `Expired A wish not blocked: ${expWishA.status}`);
  assert(lateExtendA.status === 410 && lateExtendA.json?.error === "WEDDING_EXPIRED", `Late extend A expected 410, got ${lateExtendA.status}`);
  console.log(`[PASS] At CF UTC ${checkedAtIso} (post-deadline, pre-Cron): Wedding A blocked -> resolve=404 (0 PII), open=404, rsvp=404, wish=404, lateExtend=410`);

  // 9. Verify Wedding B (extended) STILL WORKS cleanly with its OLD token across resolve/open/RSVP/wish
  const [liveResB, liveOpenB, liveRsvpB, liveWishB] = await Promise.all([
    req("POST", "/api/v1/public/invitation/resolve", { token: wedB.guestToken1 }),
    req("POST", "/api/v1/public/invitation/open", { token: wedB.guestToken1 }),
    req("POST", "/api/v1/public/rsvp", {
      token: wedB.guestToken1,
      eventId: wedB.eventId,
      status: "attending",
      partySize: 2,
      requestId: `c5-p2-live-rsvp-${crypto.randomUUID().slice(0, 8)}`,
    }),
    req("POST", "/api/v1/public/wishes", {
      token: wedB.guestToken1,
      message: "Lời chúc sau khi gia hạn thiệp B",
      requestId: `c5-p2-live-wish-${crypto.randomUUID().slice(0, 8)}`,
    }),
  ]);
  assert(liveResB.status === 200 && liveResB.json.wedding.events.length === 1, `Live B resolve failed: ${liveResB.status}`);
  assert(liveOpenB.status === 200 && liveOpenB.json?.ok === true, `Live B open failed: ${liveOpenB.status}`);
  assert(liveRsvpB.status === 200, `Live B RSVP failed: ${liveRsvpB.status}`);
  assert(liveWishB.status === 201, `Live B wish failed: ${liveWishB.status}`);
  console.log(`[PASS] At CF UTC ${checkedAtIso}: Wedding B (extended) active with OLD link -> resolve=200, open=200, rsvp=200, wish=201`);

  if (STATE_FILE) {
    fs.writeFileSync(
      STATE_FILE,
      JSON.stringify(
        {
          weddingAId: wedA.weddingId,
          weddingASlug: wedA.slug,
          weddingAExpiresAt: shortenA.json.expiresAt,
          weddingBId: wedB.weddingId,
          weddingBSlug: wedB.slug,
          weddingBExpiresAt: extendB.json.expiresAt,
          guestTokenA1: wedA.guestToken1,
          guestTokenB1: wedB.guestToken1,
        },
        null,
        2,
      ),
    );
  }
  console.log(`WEDDING_A_ID=${wedA.weddingId}`);
  console.log(`WEDDING_B_ID=${wedB.weddingId}`);
  console.log(`WEDDING_A_EXPIRES_AT=${shortenA.json.expiresAt}`);
  console.log(`WEDDING_B_EXPIRES_AT=${extendB.json.expiresAt}`);
}

async function runPostCronCheck() {
  assert(STATE_FILE && fs.existsSync(STATE_FILE), "Missing C5_STATE_FILE for post-cron check");
  const state = JSON.parse(fs.readFileSync(STATE_FILE, "utf8"));
  const emailA = getCfg("PREVIEW_ADMIN_A_EMAIL");
  const passA = getCfg("PREVIEW_ADMIN_A_PASSWORD");
  const emailB = getCfg("PREVIEW_ADMIN_B_EMAIL");
  const passB = getCfg("PREVIEW_ADMIN_B_PASSWORD");

  const sessionA = await loginAdmin(emailA, passA);
  const sessionB = await loginAdmin(emailB, passB);
  const headersA = { Authorization: `Bearer ${sessionA.token}` };
  const headersB = { Authorization: `Bearer ${sessionB.token}` };

  const [detailA, patchA, resA, detailB, resB] = await Promise.all([
    req("GET", `/api/v1/admin/weddings/${state.weddingAId}`, undefined, headersA),
    req("PATCH", `/api/v1/admin/weddings/${state.weddingAId}`, { title: "Reopen After Cron" }, headersA),
    req("POST", "/api/v1/public/invitation/resolve", { token: state.guestTokenA1 }),
    req("GET", `/api/v1/admin/weddings/${state.weddingBId}`, undefined, headersB),
    req("POST", "/api/v1/public/invitation/resolve", { token: state.guestTokenB1 }),
  ]);

  assert(detailA.status === 200, `GET purged A detail failed: ${detailA.status}`);
  assert(detailA.json.wedding.title === "[PURGED]", `Expected A title=[PURGED], got ${detailA.json.wedding.title}`);
  assert(detailA.json.wedding.fullPurgedAt !== null, "Expected A fullPurgedAt to be non-null after real Cron");
  assert(detailA.json.wedding.lifecycleState === "purged", `Expected A lifecycleState=purged, got ${detailA.json.wedding.lifecycleState}`);
  assert(detailA.json.events.length === 0 && detailA.json.revisions.length === 0 && detailA.json.media.length === 0, "Expected 0 events/revisions/media for purged A");
  assert(patchA.status === 410 && patchA.json?.error === "WEDDING_PURGED", `Expected PATCH purged A=410 WEDDING_PURGED, got ${patchA.status}`);
  assert(resA.status === 404 && !resA.text.includes("Khách A"), `Expected purged A resolve=404 (0 PII), got ${resA.status}`);

  assert(detailB.status === 200 && detailB.json.wedding.fullPurgedAt === null, "Expected B fullPurgedAt=null after Cron");
  assert(detailB.json.events.length === 1 && detailB.json.revisions.length === 1 && detailB.json.media.length === 1, "Expected B events/revisions/media intact");
  assert(resB.status === 200 && resB.json.wedding.events.length === 1 && resB.json.guest.rsvps.length === 1, `Expected B old token resolve=200 after Cron, got ${resB.status}`);

  console.log(`[PASS] Post-real-Cron API check: Wedding A fullPurgedAt=${detailA.json.wedding.fullPurgedAt}, title=[PURGED], slug=${detailA.json.wedding.slug}, events=0, revisions=0, media=0, PATCH=410, resolve=404`);
  console.log(`[PASS] Post-real-Cron API check: Wedding B intact -> fullPurgedAt=null, title="${detailB.json.wedding.title}", events=1, revisions=1, media=1, OLD guest token resolve=200 (RSVP preserved)`);
}

(PHASE === "post-cron" ? runPostCronCheck() : runSetupAndDeadline()).catch((err) => {
  console.error("C5 PHASE-2 FAILED:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
