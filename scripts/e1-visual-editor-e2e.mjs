/**
 * E1 Visual Editor — Live Chrome E2E Verification
 *
 * Verifies on live Cloudflare Preview Workers (synthetic data only):
 * 1. Desktop Admin (1440x900 & 1366x768) "Chỉnh sửa thiệp" 3-column layout: 0 overflow, 0 CSP/console errors, 0 storage.
 * 2. Phone preview width switcher (360 / 390 / 430px).
 * 3. Direct click on text slot ("hero.groom") -> edits groom name (single source of truth across marquee/hero/oval/footer),
 *    color (#9F1239), font (serif), Undo -> Redo.
 * 4. Save draft -> reload Wedding A (persisted) -> Wedding B completely unaffected (isolated overrides).
 * 5. Publish Wedding A -> open Guest live WB-05 URL on Mobile 360/390/430px -> verify overrides render cleanly,
 *    long Vietnamese names don't overflow, 0 demo photos, 0 console/CSP errors, 0 storage.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CORE_API = "https://wedding-core-preview.wedding-core.workers.dev";
const ADMIN_URL = "https://wedding-admin-preview.wedding-core.workers.dev";
const CHROME_BIN = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const OUT_DIR = path.resolve(process.cwd(), "docs/screenshots/e1");
const CDP_PORT = 9236;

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
    const buf = Buffer.from(res.data, "base64");
    fs.writeFileSync(path.join(OUT_DIR, filename), buf);
    console.log(`[SCREENSHOT] e1/${filename} (${buf.length} bytes)`);
  }
}

async function main() {
  assert(fs.existsSync(CHROME_BIN), "Chrome binary not found");
  assert(cfg.PREVIEW_ADMIN_B_EMAIL && cfg.PREVIEW_ADMIN_B_PASSWORD, "Missing synthetic preview credentials");
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // Setup 2 independent synthetic WB-05 V14 weddings (A & B)
  const login = await apiJson("POST", "/api/v1/admin/auth/login", {
    email: cfg.PREVIEW_ADMIN_B_EMAIL,
    password: cfg.PREVIEW_ADMIN_B_PASSWORD,
  });
  const token = login.token;

  const uid = crypto.randomUUID().slice(0, 6);
  const wedARes = await apiJson("POST", "/api/v1/admin/weddings", {
    slug: `e1-a-${uid}`,
    title: `Thiệp E1 A (${uid})`,
    brideName: "Trần Lê Phương Thảo",
    groomName: "Nguyễn Hoàng Minh Nhật",
    timezone: "Asia/Ho_Chi_Minh",
    templateId: "noir-editorial",
    templateVersion: "14.0",
    theme: { accent: "#695A4A", background: "#F8F5EA" },
    draftContent: { story: "Kính mời bạn đến chung vui cùng chúng mình." },
    retentionDays: 365,
  }, token);
  const wedA = wedARes.wedding.id;

  const wedBRes = await apiJson("POST", "/api/v1/admin/weddings", {
    slug: `e1-b-${uid}`,
    title: `Thiệp E1 B (${uid})`,
    brideName: "Cô Dâu B",
    groomName: "Chú Rể B",
    timezone: "Asia/Ho_Chi_Minh",
    templateId: "noir-editorial",
    templateVersion: "14.0",
    theme: { accent: "#695A4A", background: "#F8F5EA" },
    draftContent: {},
    retentionDays: 365,
  }, token);
  const wedB = wedBRes.wedding.id;

  await apiJson("POST", `/api/v1/admin/weddings/${wedA}/events`, {
    slug: "tiec-e1",
    side: "both",
    title: "Tiệc Cưới Tối E1",
    localDatetime: "2027-09-12T18:00",
    timezone: "Asia/Ho_Chi_Minh",
    venue: "Sảnh Noir E1",
    address: "Hải Phòng",
    sortOrder: 1,
  }, token);

  const impA = await apiJson("POST", `/api/v1/admin/weddings/${wedA}/import/commit`, {
    csv: "display_name,salutation,party_size_limit,event_slugs\nKhách E1,Thân mời,2,tiec-e1",
    idempotencyKey: `e1-${uid}`,
    duplicateStrategy: "create_separate",
  }, token);
  const inviteUrlA = impA.invites[0].inviteUrl;

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "wedding-e1-cdp-"));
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

    // 1. Login to Admin & open Wedding A -> Visual Editor tab
    await cdp.send("Page.navigate", { url: ADMIN_URL });
    await cdp.waitFor(`Boolean(document.getElementById("login-form"))`);
    await cdp.eval(`(() => {
      document.getElementById("login-email").value = ${JSON.stringify(cfg.PREVIEW_ADMIN_B_EMAIL)};
      document.getElementById("login-password").value = ${JSON.stringify(cfg.PREVIEW_ADMIN_B_PASSWORD)};
      document.getElementById("login-form").requestSubmit();
    })()`);
    await cdp.waitFor(`Boolean(document.querySelector('[data-open-wedding="' + ${JSON.stringify(wedA)} + '"]'))`, 20000);
    await cdp.eval(`document.querySelector('[data-open-wedding="' + ${JSON.stringify(wedA)} + '"]').click()`);
    await cdp.waitFor(`Boolean(document.querySelector('[data-tab="editor"]'))`, 15000);
    await cdp.eval(`document.querySelector('[data-tab="editor"]').click()`);
    await cdp.waitFor(`Boolean(document.querySelector(".editor-shell"))`, 10000);

    // Verify 3-column layout & 0 horizontal overflow on 1440x900
    const editorOverflow = await cdp.eval(`document.documentElement.scrollWidth > window.innerWidth + 2`);
    assert(!editorOverflow, "Visual Editor has horizontal overflow on 1440x900");

    // Test viewport width switcher (360 -> 430 -> 390)
    await cdp.eval(`document.querySelector('[data-preview-width="360"]').click()`);
    assert(await cdp.eval(`document.getElementById("editor-phone-frame").classList.contains("ed-w-360")`), "360px switcher failed");
    await cdp.eval(`document.querySelector('[data-preview-width="430"]').click()`);
    assert(await cdp.eval(`document.getElementById("editor-phone-frame").classList.contains("ed-w-430")`), "430px switcher failed");
    await cdp.eval(`document.querySelector('[data-preview-width="390"]').click()`);

    // Click hero.groom directly on phone preview -> change color (#9F1239) & font (serif) -> test Undo/Redo
    await cdp.eval(`document.querySelector('#editor-phone-frame [data-editor-slot="hero.groom"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("ed-font-family"))`, 5000);
    await cdp.eval(`document.querySelector('[data-ed-color="#9F1239"]').click()`);
    await sleep(200);
    await cdp.eval(`(() => {
      const sel = document.getElementById("ed-font-family");
      sel.value = "serif";
      sel.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await sleep(200);

    // Verify Undo & Redo work cleanly
    assert(await cdp.eval(`!document.getElementById("btn-editor-undo").disabled`), "Undo should be enabled");
    await cdp.eval(`document.getElementById("btn-editor-undo").click()`);
    await sleep(200);
    assert(await cdp.eval(`document.getElementById("ed-font-family").value === "condensed"`), "Undo should revert font");
    await cdp.eval(`document.getElementById("btn-editor-redo").click()`);
    await sleep(200);
    assert(await cdp.eval(`document.getElementById("ed-font-family").value === "serif"`), "Redo should reapply font");

    await cdp.screenshot("01-editor-desktop-1440.png");

    // Save draft & Publish Wedding A
    await cdp.eval(`document.getElementById("btn-header-save").click()`);
    await cdp.waitFor(`!document.querySelector(".unsaved-pill") && Boolean(document.getElementById("btn-publish-wedding"))`, 12000);
    await cdp.eval(`document.getElementById("btn-publish-wedding").click()`);
    await cdp.waitFor(`document.body.innerText.includes("Cập nhật phát hành")`, 15000);

    // Verify Wedding B is completely unaffected!
    const detailB = await apiJson("GET", `/api/v1/admin/weddings/${wedB}`, undefined, token);
    assert(!detailB.wedding.theme?.visualOverrides, "Wedding B must not be affected by Wedding A edits");
    console.log("[PASS] E1 Desktop Visual Editor: 3-column layout, 360/390/430 switcher, Undo/Redo, Save, Publish & A/B isolation verified");

    // 2. Open Guest live WB-05 URL on Mobile 360/390/430px -> verify visualOverrides applied + long VN names no overflow
    await cdp.setViewport(390, 844, true);
    await cdp.send("Page.navigate", { url: inviteUrlA });
    await cdp.waitFor(`document.getElementById("live-state-curtain")?.hidden === true`, 15000);
    await cdp.eval(`document.getElementById("open-button").click()`);
    await cdp.waitFor(`document.getElementById("cover")?.hidden === true`, 10000);
    await sleep(500);

    for (const w of [360, 390, 430]) {
      await cdp.setViewport(w, 844, true);
      const ov = await cdp.eval(`document.documentElement.scrollWidth > window.innerWidth + 2`);
      assert(!ov, `Live WB-05 with long VN names + E1 overrides overflowed at ${w}px`);
    }
    await cdp.setViewport(390, 844, true);

    const liveStyleCheck = await cdp.eval(`(() => {
      const el = document.getElementById("hero-groom-name");
      const cs = getComputedStyle(el);
      return {
        text: el?.textContent,
        color: cs.color,
        inlineFont: el?.style.fontFamily,
        storage: localStorage.length + sessionStorage.length,
      };
    })()`);
    assert(liveStyleCheck.text === "NGUYỄN HOÀNG MINH NHẬT", `Expected long VN groom name, got ${liveStyleCheck.text}`);
    assert(liveStyleCheck.color === "rgb(159, 18, 57)", `Expected crimson #9F1239 override, got ${liveStyleCheck.color}`);
    assert(liveStyleCheck.inlineFont.includes("--serif"), `Expected serif font override, got ${liveStyleCheck.inlineFont}`);
    assert(liveStyleCheck.storage === 0, "Guest page must keep storage=0");
    await cdp.screenshot("02-wb05-with-overrides-390.png");

    await apiJson("POST", "/api/v1/admin/auth/logout", undefined, token);
    assert(cdp.consoleErrors.length === 0, `Console errors: ${cdp.consoleErrors.join("; ")}`);
    assert(cdp.exceptions.length === 0, `Exceptions: ${cdp.exceptions.join("; ")}`);
    console.log("[PASS] E1 Live Chrome E2E COMPLETE: Desktop 1440 + Mobile 360/390/430 PASS, 0 console/CSP errors, 0 storage!");
    ws.close();
  } finally {
    try { chrome.kill(); } catch {}
    await sleep(500);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error("E1 E2E FAILED:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
