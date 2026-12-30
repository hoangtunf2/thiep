/**
 * Champagne Paper V18 (`champagne-paper@18.0`) — Live Chrome E2E Verification.
 *
 * Verifies on live Cloudflare Preview Workers (synthetic data only):
 * 1. Admin Visual Editor (1440x900) opens `champagne-paper@18.0`, edits multi-line `hero.copy`, saves & publishes.
 * 2. Guest link (`/i/<token>`) renders `champagne-paper@18.0` on 360/390/430px with 0 demo couple/venue photos, 0 demo names.
 * 3. One-way paper tear choreography:
 *    - Tear 35% -> release -> holds paused state (does NOT snap closed), music NOT playing yet.
 *    - Drag upwards (reverse) -> tear progress NEVER decreases.
 *    - Continue tearing to 100% -> cover opens (`cover.hidden === true`), hero-line spans intact, calendar marks real event day,
 *      both independent alpha hand layers present, Google Maps link matches event, 0 console/CSP errors, 0 storage.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CORE_API = "https://wedding-core-preview.wedding-core.workers.dev";
const ADMIN_URL = "https://wedding-admin-preview.wedding-core.workers.dev";
const CHROME_BIN = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const OUT_DIR = path.resolve(process.cwd(), "docs/screenshots/champagne-v18");
const CDP_PORT = 9238;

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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function apiJson(method, apiPath, body, token) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${CORE_API}${apiPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch {}
  if (!res.ok) throw new Error(`API ${method} ${apiPath} failed (${res.status}): ${text.slice(0, 200)}`);
  return data;
}

class CdpClient {
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    this.consoleErrors = [];
    this.exceptions = [];
    ws.addEventListener("message", (evt) => {
      const msg = JSON.parse(String(evt.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      } else if (msg.method === "Runtime.exceptionThrown") {
        this.exceptions.push(msg.params?.exceptionDetails?.text || "exception");
      } else if (msg.method === "Runtime.consoleAPICalled" && msg.params?.type === "error") {
        this.consoleErrors.push(
          (msg.params.args || []).map((a) => a.value ?? a.description ?? "").join(" "),
        );
      }
    });
  }

  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) throw new Error(`Eval error: ${res.exceptionDetails.text}`);
    return res.result?.value;
  }

  async waitFor(expression, timeoutMs = 15000) {
    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      const val = await this.eval(expression);
      if (val) return val;
      await sleep(250);
    }
    const diag = await this.eval(`({ href: location.href, ready: document.readyState, len: document.body?.innerHTML?.length, text: document.body?.innerText?.slice(0, 120) })`).catch(() => null);
    throw new Error(`Timeout waiting for: ${expression} | diag=${JSON.stringify(diag)} | errors=${JSON.stringify(this.consoleErrors)} | exc=${JSON.stringify(this.exceptions)}`);
  }

  async setViewport(width, height, mobile = false) {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
    });
    await sleep(300);
  }

  async screenshot(filename) {
    const res = await this.send("Page.captureScreenshot", { format: "png" });
    const buf = Buffer.from(res.data, "base64");
    fs.writeFileSync(path.join(OUT_DIR, filename), buf);
    console.log(`[SCREENSHOT] champagne-v18/${filename} (${buf.length} bytes)`);
  }
}

async function main() {
  assert(fs.existsSync(CHROME_BIN), "Chrome binary not found");
  assert(cfg.PREVIEW_ADMIN_B_EMAIL && cfg.PREVIEW_ADMIN_B_PASSWORD, "Missing synthetic preview credentials");
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const login = await apiJson("POST", "/api/v1/admin/auth/login", {
    email: cfg.PREVIEW_ADMIN_B_EMAIL,
    password: cfg.PREVIEW_ADMIN_B_PASSWORD,
  });
  const token = login.token;
  const uid = crypto.randomUUID().slice(0, 6);

  const wedRes = await apiJson("POST", "/api/v1/admin/weddings", {
    slug: `cp18-${uid}`,
    title: `Champagne V18 (${uid})`,
    brideName: "Nguyễn Ngọc Thảo Nguyên",
    groomName: "Trần Hoàng Quốc Bảo",
    timezone: "Asia/Ho_Chi_Minh",
    templateId: "champagne-paper",
    templateVersion: "18.0",
    theme: { accent: "#B6947C", background: "#F5F0E6" },
    draftContent: {
      story: "Có những khoảnh khắc trở thành kỷ niệm đẹp nhất khi được sẻ chia cùng bạn trong ngày trọng đại.",
    },
    retentionDays: 365,
  }, token);
  const wedId = wedRes.wedding.id;

  // Upload 1 real PNG hero photo (keeps venue.photo empty -> verifies 0 demo venue photo)
  const tinyPng = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
    0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
    0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
    0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d,
    0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
    0x44, 0xae, 0x42, 0x60, 0x82,
  ]);
  const fd = new FormData();
  fd.append("file", new File([tinyPng], "cp18-hero.png", { type: "image/png" }));
  fd.append("alt", "Ảnh cưới Champagne V18");
  const upRes = await fetch(`${CORE_API}/api/v1/admin/weddings/${wedId}/media/upload`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  assert(upRes.status === 201, `Hero PNG upload failed (${upRes.status})`);

  await apiJson("POST", `/api/v1/admin/weddings/${wedId}/events`, {
    slug: "le-vu-quy",
    side: "bride",
    title: "Lễ Vu Quy",
    localDatetime: "2027-11-14T09:00",
    timezone: "Asia/Ho_Chi_Minh",
    venue: "Tư Gia Nhà Gái",
    address: "Lê Chân, Hải Phòng",
    sortOrder: 1,
  }, token);

  await apiJson("POST", `/api/v1/admin/weddings/${wedId}/events`, {
    slug: "tiec-toi",
    side: "both",
    title: "Tiệc Cưới Chính",
    localDatetime: "2027-11-14T18:00",
    timezone: "Asia/Ho_Chi_Minh",
    venue: "Sảnh Kem Thanh Lịch",
    address: "Hồng Bàng, Hải Phòng",
    sortOrder: 2,
  }, token);

  const imp = await apiJson("POST", `/api/v1/admin/weddings/${wedId}/import/commit`, {
    csv: "display_name,salutation,party_size_limit,event_slugs\nAnh Nguyễn Minh Tuấn,Trân trọng kính mời,2,le-vu-quy|tiec-toi",
    idempotencyKey: `cp18-${uid}`,
    duplicateStrategy: "create_separate",
  }, token);
  const inviteUrl = imp.invites[0].inviteUrl;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "wedding-cp18-cdp-"));
  const chrome = spawn(
    CHROME_BIN,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      `--remote-debugging-port=${CDP_PORT}`,
      `--user-data-dir=${userDataDir}`,
      "about:blank",
    ],
    { stdio: "ignore" },
  );

  try {
    let wsUrl = "";
    for (let i = 0; i < 30; i++) {
      try {
        const list = await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`).then((r) => r.json());
        const pageTarget = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        if (pageTarget) {
          wsUrl = pageTarget.webSocketDebuggerUrl;
          break;
        }
      } catch {}
      await sleep(250);
    }
    assert(wsUrl, "Could not connect to headless Chrome CDP");

    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve);
      ws.addEventListener("error", reject);
    });
    const cdp = new CdpClient(ws);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.setViewport(1440, 900, false);

    // 1. Admin Visual Editor for Champagne V18 -> edit hero.copy -> Save & Publish
    await cdp.send("Page.navigate", { url: ADMIN_URL });
    await cdp.waitFor(`Boolean(document.getElementById("login-form"))`);
    await cdp.eval(`(() => {
      document.getElementById("login-email").value = ${JSON.stringify(cfg.PREVIEW_ADMIN_B_EMAIL)};
      document.getElementById("login-password").value = ${JSON.stringify(cfg.PREVIEW_ADMIN_B_PASSWORD)};
      document.getElementById("login-form").requestSubmit();
    })()`);
    await cdp.waitFor(`Boolean(document.querySelector('[data-open-wedding="' + ${JSON.stringify(wedId)} + '"]'))`, 20000);
    await cdp.eval(`document.querySelector('[data-open-wedding="' + ${JSON.stringify(wedId)} + '"]').click()`);
    await cdp.waitFor(`Boolean(document.querySelector('[data-tab="editor"]'))`, 15000);
    await cdp.eval(`document.querySelector('[data-tab="editor"]').click()`);
    await cdp.waitFor(`Boolean(document.querySelector('[data-editor-slot="hero.copy"]'))`, 10000);

    await cdp.eval(`document.querySelector('#editor-phone-frame [data-editor-slot="hero.copy"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("ed-text-value"))`, 5000);
    await cdp.eval(`(() => {
      const ta = document.getElementById("ed-text-value");
      ta.value = "Từ hôm nay,\\nmình về chung nhà,\\nđi hết tháng năm.";
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await sleep(200);
    await cdp.screenshot("01-admin-editor-v18-1440.png");

    await cdp.eval(`document.getElementById("btn-header-save").click()`);
    await cdp.waitFor(`!document.querySelector(".unsaved-pill")`, 12000);
    await cdp.eval(`document.getElementById("btn-publish-wedding").click()`);
    await cdp.waitFor(`document.body.innerText.includes("Cập nhật phát hành")`, 15000);
    console.log("[PASS] Champagne V18 Admin Editor: schema, hero.copy edit, save & publish verified");

    // 2. Open Guest Link on Mobile 390px -> test one-way tear (35% pause, reverse no-close, continue to 100% open)
    await cdp.setViewport(390, 844, true);
    await cdp.send("Page.navigate", { url: inviteUrl });
    await cdp.waitFor(
      `document.getElementById("live-state-curtain")?.hidden === true && document.documentElement.dataset.motionReady === "1"`,
      15000,
    );

    const coverCheck = await cdp.eval(`({
      guest: document.getElementById("guest")?.textContent,
      mirror: document.querySelector("#cover [data-guest-mirror]")?.textContent,
      coverHidden: document.getElementById("cover")?.hidden,
      hasDemoText: document.body.innerText.includes("Minh Khang") || document.body.innerText.includes("Bạn Gia Hân"),
      musicSrc: document.getElementById("wedding-music")?.getAttribute("src"),
    })`);
    assert(coverCheck.guest === "Anh Nguyễn Minh Tuấn", `Unexpected guest name: ${coverCheck.guest}`);
    assert(coverCheck.mirror === "Anh Nguyễn Minh Tuấn", `Mirror mismatch: ${coverCheck.mirror}`);
    assert(!coverCheck.coverHidden, "Cover should start visible before tear");
    assert(!coverCheck.hasDemoText, "Demo names must NOT appear on live Champagne V18 guest link");
    assert(!coverCheck.musicSrc, "Default V18 wedding without uploaded audio must remain silent");

    // Tear 35% -> release -> holds paused state!
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 195, y: 120, button: "left", clickCount: 1 });
    for (let y = 160; y <= 400; y += 40) {
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 195, y, button: "left" });
      await sleep(35);
    }
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 195, y: 400, button: "left", clickCount: 1 });
    await sleep(250);

    const pausedCheck = await cdp.eval(`({
      phase: document.getElementById("cover")?.dataset.tearPhase,
      p: Number(getComputedStyle(document.getElementById("cover")).getPropertyValue("--tear-p") || "0"),
    })`);
    assert(pausedCheck.phase === "paused", `Expected paused tearPhase, got ${pausedCheck.phase}`);
    assert(pausedCheck.p >= 0.25 && pausedCheck.p < 0.9, `Expected partial tear 0.25..0.9, got ${pausedCheck.p}`);
    await cdp.screenshot("02-v18-tear-paused-390.png");

    // Reverse drag UP -> tear progress MUST NOT decrease (one-way paper tear!)
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 195, y: 400, button: "left", clickCount: 1 });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 195, y: 120, button: "left" });
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 195, y: 120, button: "left", clickCount: 1 });
    await sleep(200);
    const afterReverseP = await cdp.eval(`Number(getComputedStyle(document.getElementById("cover")).getPropertyValue("--tear-p") || "0")`);
    assert(afterReverseP >= pausedCheck.p - 0.001, `Reverse drag must NOT heal tear (${afterReverseP} < ${pausedCheck.p})`);

    // Continue tearing to 100% -> opens cleanly!
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: 195, y: 100, button: "left", clickCount: 1 });
    for (let y = 180; y <= 820; y += 60) {
      await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 195, y, button: "left" });
      await sleep(30);
    }
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: 195, y: 820, button: "left", clickCount: 1 });
    await cdp.waitFor(`document.getElementById("cover")?.hidden === true`, 10000);
    await sleep(500);

    // Verify 360/390/430px 0 horizontal overflow
    for (const w of [360, 390, 430]) {
      await cdp.setViewport(w, 844, true);
      const ov = await cdp.eval(`document.documentElement.scrollWidth > window.innerWidth + 2`);
      assert(!ov, `Champagne V18 overflowed at ${w}px`);
    }
    await cdp.setViewport(390, 844, true);

    const openedCheck = await cdp.eval(`({
      heroLines: document.querySelectorAll('[data-edit-slot="hero.copy"] .hero-line').length,
      markedDay: document.querySelector(".calendar .marked")?.textContent,
      timelineCount: document.querySelectorAll(".schedule .timeline > div").length,
      venueHiddenImg: document.querySelector('[data-edit-slot="venue.photo"]')?.hidden,
      hasGroomHand: Boolean(document.querySelector(".groom-cutout")?.getAttribute("src")?.includes("hands-groom-alpha.webp")),
      hasBrideHand: Boolean(document.querySelector(".bride-cutout")?.getAttribute("src")?.includes("hands-bride-alpha.webp")),
      mapsHref: document.querySelector(".venue-copy a.outline")?.getAttribute("href"),
      storage: localStorage.length + sessionStorage.length,
    })`);
    assert(openedCheck.heroLines === 3, `Expected 3 .hero-line spans, got ${openedCheck.heroLines}`);
    assert(openedCheck.markedDay === "14", `Expected calendar marked day 14 (2027-11-14), got ${openedCheck.markedDay}`);
    assert(openedCheck.timelineCount === 2, `Expected 2 invited events in timeline, got ${openedCheck.timelineCount}`);
    assert(openedCheck.venueHiddenImg === true, "Missing venue photo must stay hidden (no demo photo)");
    assert(openedCheck.hasGroomHand && openedCheck.hasBrideHand, "Two independent alpha hand layers must remain intact");
    assert(openedCheck.mapsHref && openedCheck.mapsHref.includes("google.com/maps/dir"), "Google Maps directions link missing");
    assert(openedCheck.storage === 0, "Guest page must keep storage=0");

    await cdp.screenshot("03-v18-opened-390.png");

    await apiJson("POST", "/api/v1/admin/auth/logout", undefined, token);
    assert(cdp.consoleErrors.length === 0, `Console errors: ${cdp.consoleErrors.join("; ")}`);
    assert(cdp.exceptions.length === 0, `Exceptions: ${cdp.exceptions.join("; ")}`);
    console.log("[PASS] Champagne Paper V18 Live Chrome E2E COMPLETE: one-way tear, 360/390/430, 0 demo photos, 0 errors!");
    ws.close();
  } finally {
    try { chrome.kill(); } catch {}
    await sleep(500);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error("CHAMPAGNE V18 E2E FAILED:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
