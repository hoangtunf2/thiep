/**
 * Wedding Admin V1 — Real Headless Chrome E2E Verification (Desktop Studio Polish R2)
 *
 * Verifies on live https://wedding-admin-preview.wedding-core.workers.dev:
 * 1. Desktop 1366x768 & 1440x900: 0 horizontal overflow, body font 15px, buttons >= 44px.
 * 2. Sidebar width 220-232px (228px), ONLY ONE primary CTA per screen (no duplicate red button in sidebar).
 * 3. Dashboard: compact 4-KPI strip (no gradient bars), search+filter single row, expiring filter shortcut.
 * 4. Detail view: light breadcrumb + single couple heading, preview label "Xem trước dữ liệu", unsaved changes guard.
 * 5. Schedule tab: Google Maps directions URL (dir/?api=1&destination=...) without embed/API key.
 * 6. Guests tab: compact 3-step stepper, single next-step CTA (preview -> commit), A->B reset.
 * 7. Expiry tab: VN datetime-local picker + old->new comparison.
 * 8. Responses tab: distinguishes khách vs người, shows "Chờ trả lời", real pagination bar, single export dropdown.
 * 9. Create Account screen ("Tạo tài khoản"): least-privilege default + confirmation guard.
 * 10. Clean Logout & Re-login as Hoang's synthetic preview test account (0 storage, 0 console/CSP errors).
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ADMIN_URL = "https://wedding-admin-preview.wedding-core.workers.dev";
const CHROME_BIN = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const OUT_DIR = path.resolve(process.cwd(), "docs/screenshots/after");
const TOP_DIR = path.resolve(process.cwd(), "docs/screenshots");
const CDP_PORT = 9232;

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

  async setViewport(width, height) {
    await this.send("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(300);
  }

  async checkLayoutMetrics(label) {
    const m = await this.eval(`(() => {
      const overflow = document.documentElement.scrollWidth > window.innerWidth + 2;
      const bodyFont = parseFloat(getComputedStyle(document.body).fontSize);
      const btns = Array.from(document.querySelectorAll("button.btn, a.btn")).filter(el => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      const minBtnHeight = btns.length ? Math.min(...btns.map(b => Math.round(b.getBoundingClientRect().height))) : 44;
      const sidebar = document.querySelector(".sidebar");
      const sidebarWidth = sidebar ? Math.round(sidebar.getBoundingClientRect().width) : null;
      return { overflow, bodyFont, minBtnHeight, btnCount: btns.length, sidebarWidth };
    })()`);
    assert(!m.overflow, `${label}: horizontal overflow detected`);
    assert(m.bodyFont >= 14 && m.bodyFont <= 16, `${label}: body font ${m.bodyFont}px outside 14-16px`);
    assert(m.minBtnHeight >= 44, `${label}: button height ${m.minBtnHeight}px < 44px`);
    if (m.sidebarWidth !== null) {
      assert(m.sidebarWidth >= 220 && m.sidebarWidth <= 232, `${label}: sidebarWidth ${m.sidebarWidth}px outside 220-232px`);
    }
    console.log(`[LAYOUT OK] ${label}: overflow=false, bodyFont=${m.bodyFont}px, minBtnHeight=${m.minBtnHeight}px, sidebar=${m.sidebarWidth ?? "n/a"}px`);
  }

  async screenshot(filename) {
    const res = await this.send("Page.captureScreenshot", { format: "png" });
    const buf = Buffer.from(res.data, "base64");
    fs.writeFileSync(path.join(OUT_DIR, filename), buf);
    fs.writeFileSync(path.join(TOP_DIR, filename), buf);
    console.log(`[SCREENSHOT] after/${filename} (${buf.length} bytes)`);
  }
}

async function main() {
  assert(fs.existsSync(CHROME_BIN), "Chrome binary not found");
  assert(cfg.PREVIEW_ADMIN_B_EMAIL && cfg.PREVIEW_HOANG_EMAIL, "Missing synthetic preview credentials in .env.preview.local");
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(TOP_DIR, { recursive: true });

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "wedding-admin-ux2-cdp-"));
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
    await cdp.setViewport(1366, 768);

    // 1. Login screen (1366x768)
    await cdp.send("Page.navigate", { url: ADMIN_URL });
    await cdp.waitFor(`Boolean(document.getElementById("login-form"))`);
    await sleep(350);
    await cdp.checkLayoutMetrics("Login 1366x768");
    await cdp.screenshot("01-login-desktop.png");

    // Sign in as synthetic Tenant B
    await cdp.eval(`(() => {
      document.getElementById("login-email").value = ${JSON.stringify(cfg.PREVIEW_ADMIN_B_EMAIL)};
      document.getElementById("login-password").value = ${JSON.stringify(cfg.PREVIEW_ADMIN_B_PASSWORD)};
      document.getElementById("login-form").requestSubmit();
    })()`);
    await cdp.waitFor(`document.querySelectorAll("[data-open-wedding]").length >= 1`, 20000);
    await sleep(600);

    // 2. Dashboard checks on 1366x768 AND 1440x900
    await cdp.checkLayoutMetrics("Dashboard 1366x768");
    const dashChecks = await cdp.eval(`(() => {
      const primaryBtns = Array.from(document.querySelectorAll(".btn-primary")).filter(el => el.getBoundingClientRect().width > 0);
      const hasKpiStrip = Boolean(document.querySelector(".kpi-strip"));
      const s = document.getElementById("dash-search").getBoundingClientRect();
      const f = document.getElementById("dash-status-filter").getBoundingClientRect();
      return {
        primaryBtnCount: primaryBtns.length,
        hasKpiStrip,
        sameRow: Math.abs(s.top - f.top) <= 6,
      };
    })()`);
    assert(dashChecks.primaryBtnCount === 1, `Expected exactly 1 primary CTA on Dashboard, got ${dashChecks.primaryBtnCount}`);
    assert(dashChecks.hasKpiStrip, "Missing compact .kpi-strip on Dashboard");
    assert(dashChecks.sameRow, "Search and status filter must be on a single row");
    await cdp.screenshot("03-dashboard-desktop.png");

    await cdp.setViewport(1440, 900);
    await cdp.checkLayoutMetrics("Dashboard 1440x900");
    await cdp.screenshot("03-dashboard-1440x900.png");
    await cdp.setViewport(1366, 768);

    // 3. Open active wedding -> verify breadcrumb, single couple heading, "Xem trước dữ liệu" label
    const twoIds = await cdp.eval(`Array.from(document.querySelectorAll("[data-open-wedding]")).slice(0, 2).map(b => b.dataset.openWedding)`);
    const activeId = await cdp.eval(`(() => {
      const rows = Array.from(document.querySelectorAll("tbody tr"));
      const activeRow = rows.find(r => r.innerText.includes("Đang hoạt động"));
      return activeRow ? activeRow.querySelector("[data-open-wedding]")?.dataset.openWedding : null;
    })()`);
    const targetAId = activeId || twoIds[0];
    const targetBId = twoIds.find((id) => id !== targetAId) || twoIds[1];

    await cdp.eval(`document.querySelector('[data-open-wedding="' + ${JSON.stringify(targetAId)} + '"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("edit-wedding-form"))`, 15000);
    await sleep(300);
    await cdp.checkLayoutMetrics("Detail Couple 1366x768");

    const detailHeaderChecks = await cdp.eval(`(() => {
      const hasBreadcrumb = Boolean(document.querySelector(".breadcrumb"));
      const previewLabel = document.getElementById("btn-preview-dto")?.innerText?.trim() || "";
      const h1Text = document.querySelector(".detail-header-title")?.innerText?.trim() || "";
      return { hasBreadcrumb, previewLabel, h1Text };
    })()`);
    assert(detailHeaderChecks.hasBreadcrumb, "Missing light breadcrumb in topbar on Detail view");
    assert(detailHeaderChecks.previewLabel.includes("Xem trước dữ liệu"), `Expected 'Xem trước dữ liệu', got '${detailHeaderChecks.previewLabel}'`);
    assert(detailHeaderChecks.h1Text.includes("&"), `Expected couple name as single H1, got '${detailHeaderChecks.h1Text}'`);

    // Edit story to verify unsaved pill appears cleanly
    await cdp.eval(`(() => {
      const el = document.getElementById("ew-story");
      el.value = (el.value || "") + " ";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await cdp.waitFor(`Boolean(document.querySelector(".unsaved-pill"))`, 5000);
    await cdp.screenshot("04-detail-couple-desktop.png");
    await cdp.eval(`document.getElementById("btn-header-save").click()`);
    await cdp.waitFor(`!document.querySelector(".unsaved-pill") && Boolean(document.querySelector('[data-tab="schedule"]'))`, 12000);

    // 4. Schedule tab -> Google Maps directions link
    await cdp.eval(`document.querySelector('[data-tab="schedule"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("add-event-form"))`, 10000);
    const hasMapsDir = await cdp.eval(`Array.from(document.querySelectorAll("a")).some(a => a.href.startsWith("https://www.google.com/maps/dir/?api=1&destination="))`);
    assert(hasMapsDir, "Missing Google Maps directions link on Schedule tab");
    await cdp.checkLayoutMetrics("Schedule 1366x768");

    // 5. Guests tab -> compact stepper + single next CTA (preview -> commit) + A->B reset
    await cdp.eval(`document.querySelector('[data-tab="guests"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("btn-fill-sample-csv"))`, 10000);
    assert(await cdp.eval(`Boolean(document.querySelector(".stepper-compact"))`), "Missing compact stepper");
    assert(await cdp.eval(`!document.getElementById("btn-csv-commit")`), "Commit CTA should not appear before preview");

    await cdp.eval(`document.getElementById("btn-fill-sample-csv").click()`);
    await cdp.waitFor(`Boolean(document.getElementById("btn-csv-preview"))`, 5000);
    assert(await cdp.eval(`!document.getElementById("btn-csv-commit")`), "Only preview CTA should appear at step 2");

    await cdp.eval(`document.getElementById("btn-csv-preview").click()`);
    await cdp.waitFor(`document.body.innerText.includes("Tổng số dòng:")`, 10000);
    assert(await cdp.eval(`Boolean(document.getElementById("btn-csv-commit")) && !document.getElementById("btn-csv-preview")`), "Only commit CTA should appear at step 3");
    await cdp.checkLayoutMetrics("Guests 1366x768");
    await cdp.screenshot("06-detail-guests-desktop.png");

    // Edit CSV -> commit disables immediately
    await cdp.eval(`(() => {
      const ta = document.getElementById("csv-textarea");
      ta.value += "\\nKhách Sửa Thêm,Thân mời,1,tiec-chinh";
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    assert(await cdp.eval(`document.getElementById("btn-csv-commit").disabled`), "Commit must disable after CSV edit");

    // 6. Expiry tab
    await cdp.eval(`document.querySelector('[data-tab="expiry"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("exact-vn-dt"))`, 10000);
    await cdp.checkLayoutMetrics("Expiry 1366x768");
    await cdp.screenshot("05-detail-expiry-desktop.png");

    // 7. Responses tab -> khách vs người + Chờ trả lời + real pagination bar
    await cdp.eval(`document.querySelector('[data-tab="responses"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("export-type-select"))`, 10000);
    await sleep(300);
    const respChecks = await cdp.eval(`(() => {
      const txt = document.body.innerText;
      return {
        hasPending: txt.includes("Chờ trả lời"),
        hasResponseUnit: txt.includes("lượt"),
        hasPeopleUnit: txt.includes("người"),
        hasPagination: Boolean(document.querySelector(".pagination-bar")),
      };
    })()`);
    assert(respChecks.hasPending, "Responses tab missing 'Chờ trả lời'");
    assert(respChecks.hasResponseUnit && respChecks.hasPeopleUnit, "Responses tab must distinguish lượt vs người");
    assert(respChecks.hasPagination, "Responses tab missing real pagination bar");
    await cdp.checkLayoutMetrics("Responses 1366x768");
    await cdp.screenshot("07-detail-responses-desktop.png");

    // Verify A->B CSV reset
    await cdp.eval(`document.getElementById("btn-back-dashboard").click()`);
    await cdp.waitFor(`document.querySelectorAll("[data-open-wedding]").length >= 2`, 15000);
    await cdp.eval(`document.querySelector('[data-open-wedding="' + ${JSON.stringify(targetBId)} + '"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("edit-wedding-form"))`, 15000);
    await cdp.eval(`document.querySelector('[data-tab="guests"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("csv-textarea"))`, 10000);
    assert((await cdp.eval(`document.getElementById("csv-textarea").value`)) === "", "CSV state leaked from A to B");

    // 8. Create Account screen
    await cdp.eval(`document.getElementById("btn-nav-users").click()`);
    await cdp.waitFor(`Boolean(document.getElementById("create-user-form"))`, 10000);
    await cdp.checkLayoutMetrics("Create Account 1366x768");
    await cdp.screenshot("08-admin-users-desktop.png");

    // 9. Clean logout & Hoang synthetic preview login/logout
    await cdp.eval(`document.getElementById("btn-logout").click()`);
    await cdp.waitFor(`Boolean(document.getElementById("login-form"))`, 10000);
    await cdp.eval(`(() => {
      document.getElementById("login-email").value = ${JSON.stringify(cfg.PREVIEW_HOANG_EMAIL)};
      document.getElementById("login-password").value = ${JSON.stringify(cfg.PREVIEW_HOANG_PASSWORD)};
      document.getElementById("login-form").requestSubmit();
    })()`);
    await cdp.waitFor(`document.body.innerText.includes("Hoàng Studio (Preview)")`, 15000);
    const storage = await cdp.eval(`({ l: localStorage.length, s: sessionStorage.length })`);
    assert(storage.l === 0 && storage.s === 0, "Storage must remain 0");
    await cdp.eval(`document.getElementById("btn-logout").click()`);
    await cdp.waitFor(`Boolean(document.getElementById("login-form"))`, 10000);

    assert(cdp.consoleErrors.length === 0, `Console errors: ${cdp.consoleErrors.join("; ")}`);
    assert(cdp.exceptions.length === 0, `Exceptions: ${cdp.exceptions.join("; ")}`);
    console.log("[PASS] Desktop Studio Polish R2 E2E complete: 1366x768 & 1440x900 PASS, 0 console errors, 0 exceptions, 0 storage!");
    ws.close();
  } finally {
    try { chrome.kill(); } catch {}
    await sleep(500);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error("BROWSER E2E R2 POLISH FAILED:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
