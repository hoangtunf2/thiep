/**
 * Wedding Admin V1 — Real Headless Chrome E2E Verification & Screenshot Capture
 *
 * Launches an isolated headless Chrome instance with a temporary user-data-dir,
 * drives the live https://wedding-admin-preview.wedding-core.workers.dev via CDP,
 * verifies zero console/CSP errors, zero localStorage/sessionStorage token persistence,
 * real login/dashboard/detail/expiry/import/responses/logout flows, and saves 7 screenshots.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ADMIN_URL = "https://wedding-admin-preview.wedding-core.workers.dev";
const CHROME_BIN = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const OUT_DIR = path.resolve(process.cwd(), "docs/screenshots");
const CDP_PORT = 9229;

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
    if (res.exceptionDetails) {
      throw new Error(`Eval error: ${res.exceptionDetails.text}`);
    }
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
    await sleep(300);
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
  assert(cfg.PREVIEW_ADMIN_A_EMAIL && cfg.PREVIEW_ADMIN_A_PASSWORD, "Missing .env.preview.local");
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "wedding-admin-cdp-"));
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
    // Wait for CDP HTTP endpoint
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
    assert(wsUrl, "Could not connect to isolated headless Chrome CDP");

    const ws = new WebSocket(wsUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener("open", resolve);
      ws.addEventListener("error", reject);
    });

    const cdp = new CdpClient(ws);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.setViewport(1440, 900, false);

    // 1. Open Admin Login (Desktop)
    await cdp.send("Page.navigate", { url: ADMIN_URL });
    await cdp.waitFor(`Boolean(document.getElementById("login-form"))`);
    const storageBefore = await cdp.eval(`({ l: localStorage.length, s: sessionStorage.length })`);
    assert(storageBefore.l === 0 && storageBefore.s === 0, "Storage must be empty on login");
    await cdp.screenshot("01-login-desktop.png");

    // 2. Mobile Login responsive check
    await cdp.setViewport(390, 844, true);
    const mobileOverflow = await cdp.eval(`document.documentElement.scrollWidth > window.innerWidth + 2`);
    assert(!mobileOverflow, "Mobile login has horizontal overflow");
    await cdp.screenshot("02-login-mobile.png");

    // 3. Real Login -> Dashboard (Desktop)
    await cdp.setViewport(1440, 900, false);
    await cdp.eval(`(() => {
      document.getElementById("login-email").value = ${JSON.stringify(cfg.PREVIEW_ADMIN_A_EMAIL)};
      document.getElementById("login-password").value = ${JSON.stringify(cfg.PREVIEW_ADMIN_A_PASSWORD)};
      document.getElementById("login-form").requestSubmit();
    })()`);
    await cdp.waitFor(`document.querySelectorAll("[data-open-wedding]").length >= 10`, 20000);
    await sleep(800);
    const storageAfterLogin = await cdp.eval(`({ l: localStorage.length, s: sessionStorage.length })`);
    assert(storageAfterLogin.l === 0 && storageAfterLogin.s === 0, "Token must NOT be stored in localStorage/sessionStorage!");
    console.log("[PASS] Browser real login -> Dashboard loaded (>=10 weddings), localStorage=0, sessionStorage=0");
    await cdp.screenshot("03-dashboard-desktop.png");

    // 4. Open first active wedding detail -> Info & Events tab
    await cdp.eval(`document.querySelector("[data-open-wedding]").click()`);
    await cdp.waitFor(`Boolean(document.getElementById("edit-wedding-form"))`, 15000);
    await sleep(400);
    await cdp.screenshot("04-detail-info-desktop.png");

    // 5. Switch to 15-day Expiry tab
    await cdp.eval(`document.querySelector('[data-tab="expiry"]').click()`);
    await cdp.waitFor(`document.body.innerText.includes("expiryVersion")`, 10000);
    await sleep(300);
    await cdp.screenshot("05-detail-expiry-desktop.png");

    // 6. Switch to Import CSV & Share tab + preview sample CSV
    await cdp.eval(`document.querySelector('[data-tab="import"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("btn-fill-sample-csv"))`, 10000);
    await sleep(400);
    await cdp.eval(`document.getElementById("btn-fill-sample-csv").click()`);
    await sleep(300);
    await cdp.eval(`document.getElementById("btn-csv-preview").click()`);
    await cdp.waitFor(`document.body.innerText.includes("Tổng dòng:")`, 10000);
    await sleep(300);
    await cdp.screenshot("06-detail-import-desktop.png");

    // 7. Switch to RSVP, Wishes & CSV Export tab
    await cdp.eval(`document.querySelector('[data-tab="responses"]').click()`);
    await cdp.waitFor(`Boolean(document.querySelector('[data-export-csv="rsvps"]'))`, 10000);
    await sleep(400);
    await cdp.screenshot("07-detail-responses-desktop.png");

    // 8. Logout & verify clean return to Login with 0 storage
    await cdp.eval(`document.getElementById("btn-logout").click()`);
    await cdp.waitFor(`Boolean(document.getElementById("login-form"))`, 10000);
    const storageAfterLogout = await cdp.eval(`({ l: localStorage.length, s: sessionStorage.length })`);
    assert(storageAfterLogout.l === 0 && storageAfterLogout.s === 0, "Storage must be empty after logout");
    assert(cdp.consoleErrors.length === 0, `Console errors detected: ${cdp.consoleErrors.join("; ")}`);
    assert(cdp.exceptions.length === 0, `Uncaught exceptions: ${cdp.exceptions.join("; ")}`);
    console.log("[PASS] Real Chrome E2E complete: 0 console errors, 0 exceptions, 0 localStorage/sessionStorage, clean logout verified!");

    ws.close();
  } finally {
    try {
      chrome.kill();
    } catch {}
    await sleep(500);
    try {
      fs.rmSync(userDataDir, { recursive: true, force: true });
    } catch {}
  }
}

main().catch((err) => {
  console.error("BROWSER E2E FAILED:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
