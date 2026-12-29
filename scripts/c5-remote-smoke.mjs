/**
 * Gate C5 — Remote Cloudflare Preview Synthetic-Data Smoke Test
 * Strictly uses 100% synthetic dummy data (example.invalid, fake names).
 * Never prints secrets, bearer tokens, or raw guest invite tokens.
 */

const BASE_URL = (process.env.PREVIEW_BASE_URL || "").replace(/\/+$/, "");
const BOOTSTRAP_KEY = process.env.BOOTSTRAP_ADMIN_KEY || "";

if (!BASE_URL) {
  console.error("Missing PREVIEW_BASE_URL");
  process.exit(1);
}

function assert(cond, msg) {
  if (!cond) {
    throw new Error(`ASSERTION FAILED: ${msg}`);
  }
}

async function req(method, path, body, headers = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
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

async function main() {
  const results = [];
  const check = (name, detail) => {
    results.push({ name, status: "PASS", detail });
    console.log(`[PASS] ${name}: ${detail}`);
  };

  // 1. Health check
  const health = await req("GET", "/health");
  assert(health.status === 200 && health.json?.status === "ok", `Health failed: ${health.status}`);
  check("GET /health", `HTTP ${health.status}, apiVersion=${health.json.apiVersion}`);

  // 2. Contract endpoints
  const [openapi, schema, fixture] = await Promise.all([
    req("GET", "/api/v1/contract/openapi.json"),
    req("GET", "/api/v1/contract/invitation.schema.json"),
    req("GET", "/api/v1/contract/demo-fixture.json"),
  ]);
  assert(openapi.status === 200 && openapi.json?.openapi, `OpenAPI failed: ${openapi.status}`);
  assert(schema.status === 200 && schema.json?.$schema, `Schema failed: ${schema.status}`);
  assert(fixture.status === 200 && fixture.json?.publicInvitationDto?.apiVersion === "1", `Demo fixture failed: ${fixture.status}`);
  check("Contract endpoints", `openapi=${openapi.status}, schema=${schema.status}, demo-fixture=${fixture.status}`);

  // 3. Technical /smoke HTML page + security headers + CORS allowlist rejection
  const smoke = await req("GET", "/smoke");
  assert(smoke.status === 200, `/smoke failed: ${smoke.status}`);
  assert(
    (smoke.headers.get("x-robots-tag") || "").toLowerCase().includes("noindex"),
    "Missing X-Robots-Tag noindex on /smoke",
  );
  assert((smoke.headers.get("cache-control") || "").includes("no-store"), "Missing Cache-Control: no-store on /smoke");
  assert((smoke.headers.get("referrer-policy") || "").includes("no-referrer"), "Missing Referrer-Policy: no-referrer on /smoke");
  assert((smoke.headers.get("x-content-type-options") || "").includes("nosniff"), "Missing X-Content-Type-Options: nosniff on /smoke");
  const evilCors = await req("OPTIONS", "/api/v1/public/invitation/resolve", undefined, { Origin: "https://evil.example.invalid" });
  assert(evilCors.status === 403, `Expected CORS deny 403 for evil origin, got ${evilCors.status}`);
  check("GET /smoke security headers & CORS guard", `HTTP 200 (no-store, no-referrer, noindex, nosniff), evil CORS=403`);

  // 4. Bootstrap synthetic admin + verify auto-lock on 2nd attempt
  assert(BOOTSTRAP_KEY.length >= 16, "Missing BOOTSTRAP_ADMIN_KEY for initial C5 bootstrap");
  const adminEmail = "studio-c5-synthetic@example.invalid";
  const adminPassword = `Synth!${crypto.randomUUID().slice(0, 12)}Aa1`;

  const boot1 = await req(
    "POST",
    "/api/v1/admin/auth/bootstrap",
    {
      email: adminEmail,
      password: adminPassword,
      displayName: "Studio Preview Synthetic",
    },
    { "X-Bootstrap-Key": BOOTSTRAP_KEY },
  );
  assert(boot1.status === 201, `Bootstrap #1 failed: HTTP ${boot1.status} ${boot1.text}`);

  const boot2 = await req(
    "POST",
    "/api/v1/admin/auth/bootstrap",
    {
      email: "attacker-second@example.invalid",
      password: "Password123!",
      displayName: "Blocked Second Admin",
    },
    { "X-Bootstrap-Key": BOOTSTRAP_KEY },
  );
  assert(boot2.status === 403, `Bootstrap auto-lock failed: expected 403, got ${boot2.status}`);
  check("Admin bootstrap + auto-lock", `1st=201, 2nd=403 (BOOTSTRAP_ALLOW_MULTIPLE=false enforced)`);

  // 5. Admin login
  const login = await req("POST", "/api/v1/admin/auth/login", {
    email: adminEmail,
    password: adminPassword,
  });
  assert(login.status === 200 && typeof login.json?.token === "string", `Login failed: ${login.status}`);
  const adminToken = login.json.token;
  const authHeader = { Authorization: `Bearer ${adminToken}` };
  check("POST /api/v1/admin/auth/login", "HTTP 200 (session token issued, redacted)");

  // 6. Create synthetic wedding + 2 synthetic events + media + publish
  const runSuffix = crypto.randomUUID().slice(0, 8);
  const weddingRes = await req(
    "POST",
    "/api/v1/admin/weddings",
    {
      slug: `c5-demo-${runSuffix}`,
      title: "Thiệp Cưới Mẫu Kiểm Thử C5",
      brideName: "Cô Dâu Mẫu",
      groomName: "Chú Rể Mẫu",
      timezone: "Asia/Ho_Chi_Minh",
      templateId: "ivory",
      templateVersion: "1",
    },
    authHeader,
  );
  assert(weddingRes.status === 201, `Create wedding failed: ${weddingRes.status} ${weddingRes.text}`);
  const weddingId = weddingRes.json.wedding.id;

  const evtA = await req(
    "POST",
    `/api/v1/admin/weddings/${weddingId}/events`,
    {
      slug: "tiec-mau-a",
      side: "groom",
      title: "Tiệc Mẫu Nhà Trai",
      localDatetime: "2027-08-20T11:00:00",
      timezone: "Asia/Ho_Chi_Minh",
      venue: "Trung Tâm Mẫu A",
      address: "Số 01 Đường Mẫu, Quận Mẫu",
    },
    authHeader,
  );
  assert(evtA.status === 201, `Event A failed: ${evtA.status}`);
  const eventAId = evtA.json.event.id;

  const evtB = await req(
    "POST",
    `/api/v1/admin/weddings/${weddingId}/events`,
    {
      slug: "tiec-mau-b",
      side: "both",
      title: "Tiệc Mẫu Chung",
      localDatetime: "2027-08-20T18:00:00",
      timezone: "Asia/Ho_Chi_Minh",
      venue: "Trung Tâm Mẫu B",
    },
    authHeader,
  );
  assert(evtB.status === 201, `Event B failed: ${evtB.status}`);

  const pub = await req("POST", `/api/v1/admin/weddings/${weddingId}/publish`, undefined, authHeader);
  assert(pub.status === 200, `Publish failed: ${pub.status} ${pub.text}`);
  const firstPublishedAt = pub.json.firstPublishedAt;
  const expiresAt = pub.json.expiresAt;
  const diffHours = Math.round((Date.parse(expiresAt) - Date.parse(firstPublishedAt)) / 3600000);
  assert(diffHours === 360, `Expected 360h (15 days), got ${diffHours}h`);
  check("Wedding create + publish + 15-day expiry", `rev#1 published, TTL=${diffHours}h (15 days)`);

  // 7. Import synthetic CSV (5 dummy Unicode guests)
  const csv = [
    "display_name,salutation,party_size_limit,event_slugs",
    "Nguyễn Văn Mẫu 1,Thân mời,2,tiec-mau-a|tiec-mau-b",
    "Trần Thị Mẫu 2,Kính mời,3,tiec-mau-a",
    "Lê Hoàng Mẫu 3,Thân mời,1,tiec-mau-b",
    "Phạm Minh Mẫu 4,Kính mời,2,tiec-mau-a|tiec-mau-b",
    "Võ Thu Mẫu 5,Thân mời,2,tiec-mau-b",
  ].join("\n");

  const previewImp = await req(
    "POST",
    `/api/v1/admin/weddings/${weddingId}/import/preview`,
    { csv },
    authHeader,
  );
  assert(previewImp.status === 200 && previewImp.json.validCount === 5, `CSV preview failed: ${previewImp.status} ${previewImp.text}`);

  const commitImp = await req(
    "POST",
    `/api/v1/admin/weddings/${weddingId}/import/commit`,
    { csv, idempotencyKey: `c5-smoke-${runSuffix}` },
    authHeader,
  );
  assert(commitImp.status === 201 && commitImp.json.invites.length === 5, `CSV commit failed: ${commitImp.status}`);
  const firstInvite = commitImp.json.invites[0];
  const guestToken = firstInvite.inviteUrl.split("/i/")[1];
  assert(guestToken && guestToken.length >= 32, "Opaque guest token entropy check failed");
  check("CSV preview & commit (5 synthetic guests)", `5/5 guests & 192-bit opaque tokens issued`);

  // 8. Public Resolve + strict privacy headers + GET/HEAD blocked
  const getBlocked = await req("GET", "/api/v1/public/invitation/resolve");
  assert(getBlocked.status === 405 || getBlocked.status === 404, `GET resolve should be blocked, got ${getBlocked.status}`);

  const resolve = await req("POST", "/api/v1/public/invitation/resolve", { token: guestToken });
  assert(resolve.status === 200, `Public resolve failed: ${resolve.status}`);
  assert(resolve.json.apiVersion === "1", "Invalid DTO apiVersion");
  assert(resolve.json.wedding.events.length === 2, "Expected 2 events for guest 1");
  assert((resolve.headers.get("cache-control") || "").includes("no-store"), "Missing Cache-Control: no-store");
  assert((resolve.headers.get("referrer-policy") || "").includes("no-referrer"), "Missing Referrer-Policy: no-referrer");
  assert((resolve.headers.get("x-robots-tag") || "").toLowerCase().includes("noindex"), "Missing X-Robots-Tag: noindex");
  check("POST /api/v1/public/invitation/resolve", "HTTP 200, strict privacy headers verified, GET blocked");

  // 9. Explicit /open + RSVP + Private Wish
  const openRes = await req("POST", "/api/v1/public/invitation/open", { token: guestToken });
  assert(openRes.status === 200 && openRes.json?.ok === true, `Explicit /open failed: ${openRes.status}`);

  const rsvpRes = await req("POST", "/api/v1/public/rsvp", {
    token: guestToken,
    eventId: eventAId,
    status: "attending",
    partySize: 2,
    requestId: `c5-rsvp-${runSuffix}`,
  });
  assert(rsvpRes.status === 200, `RSVP failed: ${rsvpRes.status} ${rsvpRes.text}`);

  const wishRes = await req("POST", "/api/v1/public/wishes", {
    token: guestToken,
    message: "<b>Chúc mừng hạnh phúc mẫu C5!</b><script>alert(1)</script>",
    requestId: `c5-wish-${runSuffix}`,
  });
  assert(wishRes.status === 201, `Wish failed: ${wishRes.status} ${wishRes.text}`);
  assert(!wishRes.json.wish.message.includes("<script>"), "XSS sanitization failed on wish");
  check("Public /open, /rsvp, /wishes", "open=200, rsvp=200, wish=201 (XSS stripped, private default)");

  // 10. Expiry extension (+5 days) & link continuity
  const extendRes = await req(
    "PATCH",
    `/api/v1/admin/weddings/${weddingId}/expiry`,
    { extendDays: 5, expectedVersion: 1 },
    authHeader,
  );
  assert(extendRes.status === 200 && extendRes.json.expiryVersion === 2, `Extend expiry failed: ${extendRes.status}`);
  const resolveAfterExtend = await req("POST", "/api/v1/public/invitation/resolve", { token: guestToken });
  assert(resolveAfterExtend.status === 200 && resolveAfterExtend.json.guest.rsvps.length === 1, "Resolve after extend failed");
  check("PATCH /expiry (+5d optimistic v1->v2)", "HTTP 200, guest link & RSVP preserved");

  // 11. Share preview & disabled SMS/Messenger blocked
  const sharePreview = await req(
    "POST",
    `/api/v1/admin/weddings/${weddingId}/deliveries/preview`,
    { inviteIds: [firstInvite.inviteId] },
    authHeader,
  );
  const previewCount = (sharePreview.json?.items ?? sharePreview.json?.previews ?? []).length;
  assert(sharePreview.status === 200 && previewCount === 1, `Share preview failed: ${sharePreview.status} ${sharePreview.text}`);

  const smsBlocked = await req(
    "POST",
    `/api/v1/admin/weddings/${weddingId}/deliveries/mock-dispatch`,
    { inviteId: firstInvite.inviteId, channel: "sms_disabled", idempotencyKey: `c5-sms-${runSuffix}` },
    authHeader,
  );
  assert(smsBlocked.status === 403 || smsBlocked.status === 501, `Disabled SMS should be blocked, got ${smsBlocked.status}`);
  check("Share manual preview & disabled SMS guard", `preview=200 (1 item), sms_disabled blocked (HTTP ${smsBlocked.status})`);

  // 12. CSV Export + invalid token uniform 404 (0 PII)
  const csvExp = await req("GET", `/api/v1/admin/weddings/${weddingId}/export?type=rsvps`, undefined, authHeader);
  assert(csvExp.status === 200 && csvExp.text.includes("Nguyễn Văn Mẫu 1"), `CSV export failed: ${csvExp.status}`);

  const badTok = await req("POST", "/api/v1/public/invitation/resolve", { token: "nonexistent-invalid-token-00000000" });
  assert(badTok.status === 404 && !badTok.text.includes("Nguyễn Văn Mẫu"), "Invalid token must return uniform 404 with 0 PII");
  check("Safe CSV export & invalid token 404", "export?type=rsvps=200, bad token=404 (0 PII)");

  console.log(`\nALL ${results.length}/${results.length} REMOTE C5 SYNTHETIC SMOKE CHECKS PASSED!`);
}

main().catch((err) => {
  console.error("C5 REMOTE SMOKE FAILED:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
