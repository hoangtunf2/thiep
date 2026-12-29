/**
 * Controlled Concurrency Ladder Load Test across 10 Active Synthetic Weddings
 *
 * Tests concurrency = 3, 5, and 10 (bounded 30 requests per level, rate limit preserved).
 * Reports honest p50, p95, max, 2xx, 429, 5xx counts and stops immediately on any 5xx.
 */
import fs from "node:fs";
import path from "node:path";

const CORE_URL = "https://wedding-core-preview.wedding-core.workers.dev";
const ADMIN_URL = "https://wedding-admin-preview.wedding-core.workers.dev";

function loadEnv(filePath) {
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

async function timedFetch(url, opts = {}) {
  const t0 = performance.now();
  const res = await fetch(url, opts);
  const text = await res.text();
  const ms = performance.now() - t0;
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, ms };
}

function pct(sorted, p) {
  return Math.round(sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)] ?? 0);
}

async function runConcurrencyLevel(weddings, authHeader, concurrency, totalRequests) {
  const latencies = [];
  let ok = 0, c429 = 0, c5xx = 0, other = 0;
  let idx = 0;

  async function worker() {
    while (idx < totalRequests) {
      const i = idx++;
      const w = weddings[i % weddings.length];
      const url =
        i % 2 === 0
          ? `${CORE_URL}/api/v1/admin/weddings/${w.id}`
          : `${CORE_URL}/api/v1/admin/weddings/${w.id}/guests?page=1&limit=20`;
      const res = await timedFetch(url, { headers: { ...authHeader, Origin: ADMIN_URL } });
      latencies.push(res.ms);
      if (res.status >= 200 && res.status < 300) ok++;
      else if (res.status === 429) c429++;
      else if (res.status >= 500) c5xx++;
      else other++;
      if (c5xx > 0) throw new Error(`Aborted due to HTTP ${res.status} at concurrency=${concurrency}`);
    }
  }

  await Promise.all(Array.from({ length: concurrency }, () => worker()));
  latencies.sort((a, b) => a - b);
  const out = {
    activeWeddings: weddings.length,
    concurrency,
    totalRequests,
    ok,
    http429: c429,
    http5xx: c5xx,
    other,
    p50Ms: pct(latencies, 50),
    p95Ms: pct(latencies, 95),
    maxMs: Math.round(latencies[latencies.length - 1] ?? 0),
  };
  console.log("[CONCURRENCY_LOAD] " + JSON.stringify(out));
  return out;
}

async function main() {
  const lg = await timedFetch(`${CORE_URL}/api/v1/admin/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: ADMIN_URL },
    body: JSON.stringify({ email: cfg.PREVIEW_ADMIN_A_EMAIL, password: cfg.PREVIEW_ADMIN_A_PASSWORD }),
  });
  if (lg.status !== 200 || !lg.json?.token) throw new Error(`Login failed: ${lg.status}`);
  const auth = { Authorization: `Bearer ${lg.json.token}` };

  const list = await timedFetch(`${CORE_URL}/api/v1/admin/weddings`, {
    headers: { ...auth, Origin: ADMIN_URL },
  });
  const active10 = list.json.weddings
    .filter((w) => w.lifecycleState === "active" || w.lifecycleState === "expiring_soon")
    .slice(0, 10);
  if (active10.length < 10) throw new Error(`Expected 10 active weddings, found ${active10.length}`);

  const results = [];
  for (const c of [3, 5, 10]) {
    results.push(await runConcurrencyLevel(active10, auth, c, 30));
  }
  console.log("[CONCURRENCY_SUMMARY]=" + JSON.stringify(results));
}

main().catch((err) => {
  console.error("CONCURRENCY LOAD FAILED:", err.message);
  process.exit(1);
});
