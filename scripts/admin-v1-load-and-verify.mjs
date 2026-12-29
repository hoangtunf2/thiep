/**
 * Wedding Admin V1 — Live Preview Verification & Bounded 1/5/10-Wedding Load Test
 *
 * - 100% synthetic dummy data (example.invalid).
 * - Never prints passwords, Bearer tokens, or guest raw tokens.
 * - Preserves rate limits (never disables rate limit); aborts on any 5xx error.
 */
import fs from "node:fs";
import path from "node:path";

const CORE_URL = "https://wedding-core-preview.wedding-core.workers.dev";
const ADMIN_URL = "https://wedding-admin-preview.wedding-core.workers.dev";

function loadEnv(filePath) {
  if (!fs.existsSync(filePath)) return {};
  const out = {};
  for (const raw of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq > 0) out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return out;
}

const cfg = loadEnv(path.resolve(process.cwd(), ".env.preview.local"));
const assert = (cond, msg) => {
  if (!cond) throw new Error(`ASSERTION FAILED: ${msg}`);
};

async function timedFetch(url, opts = {}) {
  const t0 = performance.now();
  const res = await fetch(url, opts);
  const text = await res.text();
  const ms = performance.now() - t0;
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, headers: res.headers, text, json, ms };
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return Math.round(sorted[idx]);
}

async function login(email, password) {
  const r = await timedFetch(`${CORE_URL}/api/v1/admin/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ADMIN_URL },
    body: JSON.stringify({ email, password }),
  });
  assert(r.status === 200 && typeof r.json?.token === "string", `Login failed for ${email}: HTTP ${r.status}`);
  return r.json.token;
}

async function runLoadTier(label, weddings, authHeader, requestCount) {
  const latencies = [];
  let ok = 0;
  let c429 = 0;
  let c5xx = 0;
  let otherErr = 0;

  // Bounded concurrency (3 at a time) so we measure realistic load without hammering Free Tier quota
  const concurrency = 3;
  let idx = 0;

  async function worker() {
    while (idx < requestCount) {
      const i = idx++;
      const w = weddings[i % weddings.length];
      const mod = i % 3;
      let res;
      if (mod === 0) {
        res = await timedFetch(`${CORE_URL}/api/v1/admin/weddings/${w.id}`, {
          headers: { ...authHeader, Origin: ADMIN_URL },
        });
      } else if (mod === 1) {
        res = await timedFetch(`${CORE_URL}/api/v1/admin/weddings/${w.id}/guests?page=1&limit=20`, {
          headers: { ...authHeader, Origin: ADMIN_URL },
        });
      } else {
        res = await timedFetch(`${CORE_URL}/api/v1/public/invitation/resolve`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Origin: ADMIN_URL },
          body: JSON.stringify({ token: w.sampleToken }),
        });
      }
      latencies.push(res.ms);
      if (res.status >= 200 && res.status < 300) ok++;
      else if (res.status === 429) c429++;
      else if (res.status >= 500) c5xx++;
      else otherErr++;

      if (c5xx > 0) {
        throw new Error(`Aborted load tier "${label}" due to HTTP 5xx (status=${res.status})`);
      }
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  latencies.sort((a, b) => a - b);
  const summary = {
    tier: label,
    activeWeddings: weddings.length,
    totalRequests: requestCount,
    ok,
    http429: c429,
    http5xx: c5xx,
    otherErr,
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    maxMs: Math.round(latencies[latencies.length - 1] ?? 0),
  };
  console.log(`[LOAD] ${JSON.stringify(summary)}`);
  return summary;
}

async function main() {
  // 1. Verify Admin static Worker security headers + Core CORS allowlist
  const adminPage = await timedFetch(ADMIN_URL);
  assert(adminPage.status === 200, `Admin preview HTTP ${adminPage.status}`);
  const csp = adminPage.headers.get("content-security-policy") || "";
  assert(csp.includes("script-src 'self'") && csp.includes(CORE_URL), "Admin CSP missing strict rules");
  assert((adminPage.headers.get("cache-control") || "").includes("no-store"), "Admin missing no-store");
  assert((adminPage.headers.get("referrer-policy") || "").includes("no-referrer"), "Admin missing no-referrer");
  assert((adminPage.headers.get("x-robots-tag") || "").toLowerCase().includes("noindex"), "Admin missing noindex");
  assert(adminPage.headers.get("x-frame-options") === "DENY", "Admin missing X-Frame-Options: DENY");
  console.log("[PASS] Admin Preview HTTP 200 + strict CSP/no-store/no-referrer/noindex/X-Frame-Options verified");

  const corsOk = await timedFetch(`${CORE_URL}/api/v1/admin/weddings`, {
    method: "OPTIONS",
    headers: { Origin: ADMIN_URL },
  });
  assert(corsOk.status === 204 && corsOk.headers.get("access-control-allow-origin") === ADMIN_URL, `CORS allow failed: ${corsOk.status}`);
  const corsDeny = await timedFetch(`${CORE_URL}/api/v1/admin/weddings`, {
    method: "OPTIONS",
    headers: { Origin: "https://evil-attacker.example.invalid" },
  });
  assert(corsDeny.status === 403, `CORS deny failed: ${corsDeny.status}`);
  console.log("[PASS] Core Preview CORS allows exact Admin origin (204) and rejects unknown origin (403)");

  // 2. Login 2 independent studio tenants from gitignored .env.preview.local
  const tokenA = await login(cfg.PREVIEW_ADMIN_A_EMAIL, cfg.PREVIEW_ADMIN_A_PASSWORD);
  const tokenB = await login(cfg.PREVIEW_ADMIN_B_EMAIL, cfg.PREVIEW_ADMIN_B_PASSWORD);
  const authA = { Authorization: `Bearer ${tokenA}` };
  const authB = { Authorization: `Bearer ${tokenB}` };
  console.log("[PASS] Logged in Tenant A & Tenant B via CORS origin");

  // 3. Seed 10 active synthetic weddings for Tenant A (each published with 3 synthetic guests)
  const runId = crypto.randomUUID().slice(0, 6);
  const seeded = [];
  for (let i = 1; i <= 10; i++) {
    const slug = `admin-v1-w${String(i).padStart(2, "0")}-${runId}`;
    const wRes = await timedFetch(`${CORE_URL}/api/v1/admin/weddings`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authA, Origin: ADMIN_URL },
      body: JSON.stringify({
        slug,
        title: `Thiệp Kiểm Tải #${i} (${runId})`,
        brideName: `Cô Dâu Mẫu ${i}`,
        groomName: `Chú Rể Mẫu ${i}`,
        draftContent: {
          brideParents: `Ông Bà Nhà Gái Mẫu ${i}`,
          groomParents: `Ông Bà Nhà Trai Mẫu ${i}`,
        },
      }),
    });
    assert(wRes.status === 201, `Create w${i} failed: ${wRes.status} ${wRes.text}`);
    const id = wRes.json.wedding.id;

    const eRes = await timedFetch(`${CORE_URL}/api/v1/admin/weddings/${id}/events`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authA, Origin: ADMIN_URL },
      body: JSON.stringify({
        slug: "tiec-chinh",
        side: "both",
        title: `Tiệc Mẫu ${i}`,
        localDatetime: "2027-10-10T18:00:00",
        timezone: "Asia/Ho_Chi_Minh",
        venue: `Trung Tâm Mẫu ${i}`,
      }),
    });
    assert(eRes.status === 201, `Create event w${i} failed: ${eRes.status}`);

    const pRes = await timedFetch(`${CORE_URL}/api/v1/admin/weddings/${id}/publish`, {
      method: "POST",
      headers: { ...authA, Origin: ADMIN_URL },
    });
    assert(pRes.status === 200, `Publish w${i} failed: ${pRes.status}`);

    const csv = [
      "display_name,salutation,party_size_limit,event_slugs",
      `Khách Mẫu ${i}-1,Thân mời,2,tiec-chinh`,
      `Khách Mẫu ${i}-2,Kính mời,2,tiec-chinh`,
      `Khách Mẫu ${i}-3,Thân mời,1,tiec-chinh`,
    ].join("\n");
    const idemKey = `admin-load-${slug}`;
    const imp1 = await timedFetch(`${CORE_URL}/api/v1/admin/weddings/${id}/import/commit`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authA, Origin: ADMIN_URL },
      body: JSON.stringify({ csv, idempotencyKey: idemKey }),
    });
    assert(imp1.status === 201 && imp1.json.invites.length === 3, `Import w${i} failed: ${imp1.status}`);

    // On Wedding #1, test idempotent duplicate commit + expiry extension + cross-tenant 403
    if (i === 1) {
      const impReplay = await timedFetch(`${CORE_URL}/api/v1/admin/weddings/${id}/import/commit`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...authA, Origin: ADMIN_URL },
        body: JSON.stringify({ csv, idempotencyKey: idemKey }),
      });
      assert(
        impReplay.status === 200 && impReplay.json.idempotentReplay === true,
        `Import replay failed: ${impReplay.status}`,
      );
      const ext = await timedFetch(`${CORE_URL}/api/v1/admin/weddings/${id}/expiry`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...authA, Origin: ADMIN_URL },
        body: JSON.stringify({ extendDays: 7, expectedVersion: 1 }),
      });
      assert(ext.status === 200 && ext.json.expiryVersion === 2, `Extend w1 failed: ${ext.status}`);

      const crossB = await timedFetch(`${CORE_URL}/api/v1/admin/weddings/${id}`, {
        headers: { ...authB, Origin: ADMIN_URL },
      });
      assert(crossB.status === 403, `Cross-tenant check failed: ${crossB.status}`);
      console.log("[PASS] Verified import idempotent replay (200), expiry extend (v1->v2), and Tenant B cross-access denied (403)");
    }

    const sampleToken = imp1.json.invites[0].inviteUrl.split("/i/")[1];
    seeded.push({ id, slug, sampleToken });
  }
  console.log(`[PASS] Seeded 10 active synthetic weddings (${seeded.length * 3} guests) for Tenant A`);

  // 4. Bounded Load Measurement: 1 / 5 / 10 active weddings (preserving rate limit!)
  const t1 = await runLoadTier("1_wedding", seeded.slice(0, 1), authA, 15);
  const t5 = await runLoadTier("5_weddings", seeded.slice(0, 5), authA, 30);
  const t10 = await runLoadTier("10_weddings", seeded.slice(0, 10), authA, 45);

  console.log("[SUMMARY_LOAD_JSON]=" + JSON.stringify([t1, t5, t10]));
}

main().catch((err) => {
  console.error("ADMIN V1 VERIFY FAILED:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
