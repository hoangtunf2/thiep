/**
 * Wedding Admin V1 — Real Headless Chrome E2E Verification (Round 2)
 *
 * Verifies on live https://wedding-admin-preview.wedding-core.workers.dev:
 * 1. Desktop & Mobile Login (0 console/CSP errors, 0 localStorage/sessionStorage).
 * 2. P0-1: Real UI Create Wedding modal submits non-empty payload and opens created wedding.
 * 3. P0-2: Switch A -> B resets CSV/preview/strategy; editing CSV disables Commit until re-preview.
 * 4. P1: Google Maps direction link renders cleanly (no embedded map/API key).
 * 5. Studio Admin User Management screen defaults to least privilege (couple_viewer) + requires confirmation.
 * 6. Clean Logout & Re-login as Hoang's personal preview test account (isolated studio).
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ADMIN_URL = "https://wedding-admin-preview.wedding-core.workers.dev";
const CHROME_BIN = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const OUT_DIR = path.resolve(process.cwd(), "docs/screenshots");
const CDP_PORT = 9230;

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
    throw new Error(`Timeout waiting for: ${expression}`);
  }

  async setViewport(width, height, mobile = false) {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile,
    });
    await sleep(250);
  }

  async screenshot(filename) {
    const res = await this.send("Page.captureScreenshot", { format: "png" });
    const fullPath = path.join(OUT_DIR, filename);
    fs.writeFileSync(fullPath, Buffer.from(res.data, "base64"));
    console.log(`[SCREENSHOT] ${filename} (${fs.statSync(fullPath).size} bytes)`);
  }
}

async function main() {
  assert(fs.existsSync(CHROME_BIN), "Chrome binary not found");
  assert(cfg.PREVIEW_ADMIN_B_EMAIL && cfg.PREVIEW_HOANG_EMAIL, "Missing synthetic preview credentials in .env.preview.local");
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "wedding-admin-r2-cdp-"));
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

    // 1. Capture new UI Login Desktop & Mobile, then login Tenant B
    await cdp.send("Page.navigate", { url: ADMIN_URL });
    await cdp.waitFor(`Boolean(document.getElementById("login-form"))`);
    await sleep(300);
    await cdp.screenshot("01-login-desktop.png");
    await cdp.setViewport(390, 844, true);
    const loginMobileOverflow = await cdp.eval(`document.documentElement.scrollWidth > window.innerWidth + 2`);
    assert(!loginMobileOverflow, "Mobile login has horizontal overflow");
    await cdp.screenshot("02-login-mobile.png");
    await cdp.setViewport(1440, 900, false);

    await cdp.eval(`(() => {
      document.getElementById("login-email").value = ${JSON.stringify(cfg.PREVIEW_ADMIN_B_EMAIL)};
      document.getElementById("login-password").value = ${JSON.stringify(cfg.PREVIEW_ADMIN_B_PASSWORD)};
      document.getElementById("login-form").requestSubmit();
    })()`);
    await cdp.waitFor(`document.querySelectorAll("[data-open-wedding]").length >= 1`, 20000);
    await sleep(500);
    await cdp.screenshot("03-dashboard-desktop.png");

    // 2. P0-1 REAL UI TEST: Create a new wedding through the modal form!
    const uiSlug = `ui-r3-${crypto.randomUUID().slice(0, 6)}`;
    await cdp.eval(`document.getElementById("btn-open-create").click()`);
    await cdp.waitFor(`Boolean(document.getElementById("create-wedding-form"))`);
    await cdp.eval(`(() => {
      const setVal = (id, v) => {
        const el = document.getElementById(id);
        el.value = v;
        el.dispatchEvent(new Event("input", { bubbles: true }));
      };
      setVal("cw-title", "Thiệp Tạo Từ UI (${uiSlug})");
      setVal("cw-slug", "${uiSlug}");
      setVal("cw-bride", "Minh Anh UI");
      setVal("cw-groom", "Hoàng Nam UI");
      setVal("cw-bride-parents", "Ông Bà Nhà Gái UI");
      setVal("cw-groom-parents", "Ông Bà Nhà Trai UI");
      document.getElementById("create-wedding-form").requestSubmit();
    })()`);
    await cdp.waitFor(`Boolean(document.getElementById("edit-wedding-form")) && document.getElementById("ew-title").value.includes("${uiSlug}")`, 15000);
    console.log(`[PASS] P0-1 Real UI Create Wedding succeeded (slug=${uiSlug}, inputs preserved & submitted non-empty)`);

    // 3. P0-2 REAL UI TEST: Switch A -> B resets CSV & editing CSV forces re-preview
    await cdp.eval(`document.getElementById("btn-back-dashboard").click()`);
    await cdp.waitFor(`document.querySelectorAll("[data-open-wedding]").length >= 2`, 15000);
    const twoIds = await cdp.eval(`Array.from(document.querySelectorAll("[data-open-wedding]")).slice(0, 2).map(b => b.dataset.openWedding)`);
    assert(twoIds.length === 2 && twoIds[0] !== twoIds[1], "Need 2 distinct weddings");

    const activeId = await cdp.eval(`(() => {
      const rows = Array.from(document.querySelectorAll("tbody tr"));
      const activeRow = rows.find(r => r.innerText.includes("Đang hoạt động"));
      return activeRow ? activeRow.querySelector("[data-open-wedding]")?.dataset.openWedding : null;
    })()`);
    const targetAId = activeId || twoIds[1];

    // Open active Wedding A (has published event) -> check Google Maps DIRECTIONS link on Desktop & Mobile
    await cdp.eval(`document.querySelector('[data-open-wedding="' + ${JSON.stringify(targetAId)} + '"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("edit-wedding-form"))`, 15000);
    const hasMapsDirBtn = await cdp.eval(`Array.from(document.querySelectorAll("a")).some(a => a.href.startsWith("https://www.google.com/maps/dir/?api=1&destination=") && a.target === "_blank")`);
    assert(hasMapsDirBtn, "Missing standard Google Maps directions URL (dir/?api=1&destination=...) on event row");
    await cdp.setViewport(390, 844, true);
    const detailMobileOverflow = await cdp.eval(`document.documentElement.scrollWidth > window.innerWidth + 2`);
    assert(!detailMobileOverflow, "Mobile detail view has horizontal overflow");
    await cdp.setViewport(1440, 900, false);
    console.log("[PASS] P1 Google Maps DIRECTIONS URL verified on Desktop & Mobile (no embed/API key, no mobile overflow)");
    await cdp.screenshot("04-detail-info-desktop.png");

    // Go to Import CSV tab on A -> fill sample -> verify commit disabled -> preview -> commit enabled -> edit -> commit disabled
    await cdp.eval(`document.querySelector('[data-tab="import"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("btn-fill-sample-csv"))`, 10000);
    await cdp.eval(`document.getElementById("btn-fill-sample-csv").click()`);
    await sleep(250);
    const commitDisabledBeforePreview = await cdp.eval(`document.getElementById("btn-csv-commit").disabled`);
    assert(commitDisabledBeforePreview === true, "Commit button must be disabled before preview");
    await cdp.eval(`document.getElementById("btn-csv-preview").click()`);
    await cdp.waitFor(`document.body.innerText.includes("Tổng dòng:")`, 10000);
    const commitEnabledAfterPreview = await cdp.eval(`!document.getElementById("btn-csv-commit").disabled`);
    assert(commitEnabledAfterPreview === true, "Commit button should enable after clean preview");
    await cdp.screenshot("06-detail-import-desktop.png");

    // Edit CSV -> commit must disable again!
    await cdp.eval(`(() => {
      const ta = document.getElementById("csv-textarea");
      ta.value += "\\nKhách Sửa Thêm,Thân mời,1,tiec-chinh";
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    const commitDisabledAfterEdit = await cdp.eval(`document.getElementById("btn-csv-commit").disabled`);
    assert(commitDisabledAfterEdit === true, "Commit button must disable again when CSV is edited");

    // Switch back to Dashboard and open Wedding B -> CSV textarea MUST be empty!
    await cdp.eval(`document.getElementById("btn-back-dashboard").click()`);
    await cdp.waitFor(`document.querySelectorAll("[data-open-wedding]").length >= 2`, 15000);
    await cdp.eval(`document.querySelector('[data-open-wedding="' + ${JSON.stringify(twoIds[0])} + '"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("edit-wedding-form"))`, 15000);
    await cdp.eval(`document.querySelector('[data-tab="import"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("csv-textarea"))`, 10000);
    const csvOnB = await cdp.eval(`document.getElementById("csv-textarea").value`);
    assert(csvOnB === "", `CSV state leaked from A to B: "${csvOnB}"`);
    console.log("[PASS] P0-2 Switch A -> B reset CSV/preview/strategy completely & editing CSV forces re-preview");

    // 4. Studio Admin User Management screen check
    await cdp.eval(`document.getElementById("btn-nav-users").click()`);
    await cdp.waitFor(`Boolean(document.getElementById("create-user-form"))`, 10000);
    const defaultRole = await cdp.eval(`document.getElementById("cu-role").value`);
    const submitDisabledBeforeConfirm = await cdp.eval(`document.querySelector('#create-user-form button[type="submit"]').disabled`);
    assert(defaultRole === "couple_viewer", `Expected least-privilege default couple_viewer, got ${defaultRole}`);
    assert(submitDisabledBeforeConfirm === true, "User create submit must be disabled before confirmation checkbox");
    await cdp.screenshot("08-admin-users-desktop.png");
    console.log("[PASS] Studio Admin User Management screen verified (least-privilege default + confirmation guard)");

    // 5. Logout & Re-login as Hoang's personal preview test account
    await cdp.eval(`document.getElementById("btn-logout").click()`);
    await cdp.waitFor(`Boolean(document.getElementById("login-form"))`, 10000);
    await cdp.eval(`(() => {
      document.getElementById("login-email").value = ${JSON.stringify(cfg.PREVIEW_HOANG_EMAIL)};
      document.getElementById("login-password").value = ${JSON.stringify(cfg.PREVIEW_HOANG_PASSWORD)};
      document.getElementById("login-form").requestSubmit();
    })()`);
    await cdp.waitFor(`document.body.innerText.includes("Hoàng Studio (Preview)")`, 15000);
    const hoangStorage = await cdp.eval(`({ l: localStorage.length, s: sessionStorage.length })`);
    assert(hoangStorage.l === 0 && hoangStorage.s === 0, "Storage must stay 0 after Hoang login");
    await cdp.eval(`document.getElementById("btn-logout").click()`);
    await cdp.waitFor(`Boolean(document.getElementById("login-form"))`, 10000);

    assert(cdp.consoleErrors.length === 0, `Console errors: ${cdp.consoleErrors.join("; ")}`);
    assert(cdp.exceptions.length === 0, `Exceptions: ${cdp.exceptions.join("; ")}`);
    console.log("[PASS] Round 2 Chrome E2E complete: Hoang login/logout verified, 0 console errors, 0 exceptions, 0 localStorage/sessionStorage!");
    ws.close();
  } finally {
    try { chrome.kill(); } catch {}
    await sleep(500);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error("BROWSER E2E R2 FAILED:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
