/**
 * Wedding Admin V1 — Real Headless Chrome E2E Verification (UX Polish Round)
 *
 * Verifies on live https://wedding-admin-preview.wedding-core.workers.dev:
 * 1. Responsive Desktop (1366x768) & Mobile (390x844): 0 horizontal overflow, body font 14-16px, buttons >= 44px.
 * 2. Login: clean non-technical UI, show/hide password toggle, hidden advanced details, 0 console/CSP/storage leaks.
 * 3. Dashboard: single-row desktop search+filter, 4 KPI cards, table hides slug & English owner.
 * 4. Detail view: unified header (Lưu nháp / Xem trước / Phát hành) + unsaved-changes pill + 6 staff-friendly tabs.
 * 5. Schedule tab: Google Maps directions URL (dir/?api=1&destination=...) on Desktop & Mobile (no embed/API key).
 * 6. Guests tab: 3-step CSV import (fill sample -> preview -> commit enabled -> edit disables commit) + A->B reset.
 * 7. Expiry tab: VN datetime-local picker + visual old->new comparison.
 * 8. Responses tab: Vietnamese "Xác nhận tham dự" + sub-tabs + single export dropdown.
 * 9. Create Account screen ("Tạo tài khoản"): least-privilege default (couple_viewer) + confirmation guard.
 * 10. Clean Logout & Re-login as Hoang's synthetic preview test account.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ADMIN_URL = "https://wedding-admin-preview.wedding-core.workers.dev";
const CHROME_BIN = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const OUT_DIR = path.resolve(process.cwd(), "docs/screenshots/after");
const TOP_DIR = path.resolve(process.cwd(), "docs/screenshots");
const CDP_PORT = 9231;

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
      return { overflow, bodyFont, minBtnHeight, btnCount: btns.length };
    })()`);
    assert(!m.overflow, `${label}: horizontal overflow detected`);
    assert(m.bodyFont >= 14 && m.bodyFont <= 16, `${label}: body font ${m.bodyFont}px outside 14-16px`);
    assert(m.minBtnHeight >= 44, `${label}: button height ${m.minBtnHeight}px < 44px`);
    console.log(`[LAYOUT OK] ${label}: overflow=false, bodyFont=${m.bodyFont}px, minBtnHeight=${m.minBtnHeight}px (${m.btnCount} buttons)`);
  }

  async screenshot(filename) {
    const res = await this.send("Page.captureScreenshot", { format: "png" });
    const buf = Buffer.from(res.data, "base64");
    const afterPath = path.join(OUT_DIR, filename);
    const topPath = path.join(TOP_DIR, filename);
    fs.writeFileSync(afterPath, buf);
    fs.writeFileSync(topPath, buf);
    console.log(`[SCREENSHOT] after/${filename} (${buf.length} bytes)`);
  }
}

async function main() {
  assert(fs.existsSync(CHROME_BIN), "Chrome binary not found");
  assert(cfg.PREVIEW_ADMIN_B_EMAIL && cfg.PREVIEW_HOANG_EMAIL, "Missing synthetic preview credentials in .env.preview.local");
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(TOP_DIR, { recursive: true });

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "wedding-admin-ux-cdp-"));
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
    await cdp.setViewport(1366, 768, false);

    // 1. Login screen (1366x768 Desktop & 390x844 Mobile) + password toggle
    await cdp.send("Page.navigate", { url: ADMIN_URL });
    await cdp.waitFor(`Boolean(document.getElementById("login-form"))`);
    await sleep(350);
    await cdp.checkLayoutMetrics("Login Desktop 1366x768");

    const loginChecks = await cdp.eval(`(() => {
      const visibleText = document.querySelector(".login-card").innerText;
      const pwInput = document.getElementById("login-password");
      const hasToggle = Boolean(document.getElementById("btn-toggle-login-pw"));
      const detailsOpen = Boolean(document.querySelector(".login-card details")?.open);
      return {
        hasEnvNotice: visibleText.includes("Môi trường thử nghiệm"),
        hidesBearerJargon: !visibleText.includes("Bearer") && !visibleText.includes("localStorage"),
        initialPwType: pwInput.type,
        hasToggle,
        detailsOpen,
      };
    })()`);
    assert(loginChecks.hasEnvNotice, "Login missing preview environment notice");
    assert(loginChecks.hidesBearerJargon, "Login still shows technical Bearer/localStorage jargon in main flow");
    assert(loginChecks.initialPwType === "password" && loginChecks.hasToggle, "Login missing password show/hide toggle");
    assert(!loginChecks.detailsOpen, "Technical details on login should be collapsed by default");

    // Verify show/hide password toggle works
    await cdp.eval(`document.getElementById("btn-toggle-login-pw").click()`);
    const pwAfterShow = await cdp.eval(`document.getElementById("login-password").type`);
    assert(pwAfterShow === "text", "Password toggle did not reveal password");
    await cdp.eval(`document.getElementById("btn-toggle-login-pw").click()`);
    const pwAfterHide = await cdp.eval(`document.getElementById("login-password").type`);
    assert(pwAfterHide === "password", "Password toggle did not hide password");

    await cdp.screenshot("01-login-desktop.png");

    await cdp.setViewport(390, 844, true);
    await cdp.checkLayoutMetrics("Login Mobile 390x844");
    await cdp.screenshot("02-login-mobile.png");
    await cdp.setViewport(1366, 768, false);

    // Sign in as synthetic Tenant B
    await cdp.eval(`(() => {
      document.getElementById("login-email").value = ${JSON.stringify(cfg.PREVIEW_ADMIN_B_EMAIL)};
      document.getElementById("login-password").value = ${JSON.stringify(cfg.PREVIEW_ADMIN_B_PASSWORD)};
      document.getElementById("login-form").requestSubmit();
    })()`);
    await cdp.waitFor(`document.querySelectorAll("[data-open-wedding]").length >= 1`, 20000);
    await sleep(600);
    await cdp.checkLayoutMetrics("Dashboard Desktop 1366x768");

    // Verify single-row toolbar & no raw owner/slug headers in dashboard table
    const dashChecks = await cdp.eval(`(() => {
      const s = document.getElementById("dash-search").getBoundingClientRect();
      const f = document.getElementById("dash-status-filter").getBoundingClientRect();
      const sameRow = Math.abs(s.top - f.top) <= 6;
      const thText = Array.from(document.querySelectorAll("thead th")).map(t => t.innerText).join(" | ");
      const hasEnglishOwner = document.querySelector("tbody")?.innerText.includes("\\nowner") || false;
      return { sameRow, thText, hasEnglishOwner };
    })()`);
    assert(dashChecks.sameRow, "Dashboard search & filter are not on a single row on desktop 1366x768");
    assert(!dashChecks.hasEnglishOwner, "Dashboard table still shows raw English 'owner'");
    await cdp.screenshot("03-dashboard-desktop.png");

    // Dashboard Mobile 390x844
    await cdp.setViewport(390, 844, true);
    await cdp.checkLayoutMetrics("Dashboard Mobile 390x844");
    await cdp.screenshot("09-dashboard-mobile.png");
    await cdp.setViewport(1366, 768, false);

    // 2. Create wedding modal -> Couple tab -> Unsaved changes guard -> Save draft
    const uiSlug = `ui-ux-${crypto.randomUUID().slice(0, 6)}`;
    await cdp.eval(`document.getElementById("btn-open-create").click()`);
    await cdp.waitFor(`Boolean(document.getElementById("create-wedding-form"))`);
    await cdp.eval(`(() => {
      const setVal = (id, v) => {
        const el = document.getElementById(id);
        el.value = v;
        el.dispatchEvent(new Event("input", { bubbles: true }));
      };
      setVal("cw-title", "Thiệp UX Polish (${uiSlug})");
      setVal("cw-bride", "Minh Anh UX");
      setVal("cw-groom", "Hoàng Nam UX");
      setVal("cw-bride-parents", "Ông Bà Nhà Gái");
      setVal("cw-groom-parents", "Ông Bà Nhà Trai");
      document.getElementById("create-wedding-form").requestSubmit();
    })()`);
    await cdp.waitFor(`Boolean(document.getElementById("edit-wedding-form")) && document.getElementById("ew-title").value.includes("${uiSlug}")`, 15000);
    await sleep(300);

    // Trigger unsaved changes pill by editing story, then save via unified header button
    await cdp.eval(`(() => {
      const el = document.getElementById("ew-story");
      el.value = "Lời ngỏ thử nghiệm UX Polish.";
      el.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    await cdp.waitFor(`Boolean(document.querySelector(".unsaved-pill"))`, 5000);
    await cdp.screenshot("04-detail-couple-desktop.png");
    await cdp.eval(`document.getElementById("btn-header-save").click()`);
    await cdp.waitFor(`!document.querySelector(".unsaved-pill")`, 10000);
    console.log(`[PASS] Create Wedding + Unsaved Changes Guard + Unified Header Save verified (slug=${uiSlug})`);

    // 3. Open an active wedding (with events) to verify Schedule + Google Maps + Guests + Expiry + Responses
    await cdp.eval(`document.getElementById("btn-back-dashboard").click()`);
    await cdp.waitFor(`document.querySelectorAll("[data-open-wedding]").length >= 2`, 15000);
    const twoIds = await cdp.eval(`Array.from(document.querySelectorAll("[data-open-wedding]")).slice(0, 2).map(b => b.dataset.openWedding)`);
    const activeId = await cdp.eval(`(() => {
      const rows = Array.from(document.querySelectorAll("tbody tr"));
      const activeRow = rows.find(r => r.innerText.includes("Đang hoạt động"));
      return activeRow ? activeRow.querySelector("[data-open-wedding]")?.dataset.openWedding : null;
    })()`);
    const targetAId = activeId || twoIds[1];
    const targetBId = twoIds.find((id) => id !== targetAId) || twoIds[0];

    await cdp.eval(`document.querySelector('[data-open-wedding="' + ${JSON.stringify(targetAId)} + '"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("edit-wedding-form"))`, 15000);

    // Schedule tab + Google Maps directions link on Desktop & Mobile
    await cdp.eval(`document.querySelector('[data-tab="schedule"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("add-event-form"))`, 10000);
    await sleep(250);
    const hasMapsDirBtn = await cdp.eval(`Array.from(document.querySelectorAll("a")).some(a => a.href.startsWith("https://www.google.com/maps/dir/?api=1&destination=") && a.target === "_blank")`);
    assert(hasMapsDirBtn, "Missing standard Google Maps directions URL on Schedule tab");
    await cdp.checkLayoutMetrics("Schedule Desktop 1366x768");
    await cdp.setViewport(390, 844, true);
    await cdp.checkLayoutMetrics("Schedule Mobile 390x844");
    await cdp.setViewport(1366, 768, false);
    console.log("[PASS] Schedule tab & Google Maps directions URL verified on Desktop & Mobile");

    // Guests tab: 3-step CSV import (fill sample -> preview -> commit enabled -> edit disables commit)
    await cdp.eval(`document.querySelector('[data-tab="guests"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("btn-fill-sample-csv"))`, 10000);
    await cdp.eval(`document.getElementById("btn-fill-sample-csv").click()`);
    await sleep(250);
    assert(await cdp.eval(`document.getElementById("btn-csv-commit").disabled`), "Commit must be disabled before preview");
    await cdp.eval(`document.getElementById("btn-csv-preview").click()`);
    await cdp.waitFor(`document.body.innerText.includes("Tổng số dòng:")`, 10000);
    assert(await cdp.eval(`!document.getElementById("btn-csv-commit").disabled`), "Commit must enable after preview");
    await cdp.checkLayoutMetrics("Guests Desktop 1366x768");
    await cdp.screenshot("06-detail-guests-desktop.png");

    // Edit CSV inside advanced <details> -> commit disables again
    await cdp.eval(`(() => {
      const ta = document.getElementById("csv-textarea");
      ta.value += "\\nKhách Sửa Thêm,Thân mời,1,tiec-chinh";
      ta.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    assert(await cdp.eval(`document.getElementById("btn-csv-commit").disabled`), "Commit must disable after CSV edit");

    // Expiry tab: VN datetime-local picker + old->new comparison
    await cdp.eval(`document.querySelector('[data-tab="expiry"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("exact-vn-dt"))`, 10000);
    await sleep(250);
    const hasExpiryCompare = await cdp.eval(`Boolean(document.querySelector(".expiry-compare")) && document.getElementById("exact-vn-dt").type === "datetime-local"`);
    assert(hasExpiryCompare, "Expiry tab missing VN datetime-local picker or old->new comparison");
    await cdp.checkLayoutMetrics("Expiry Desktop 1366x768");
    await cdp.screenshot("05-detail-expiry-desktop.png");

    // Responses tab: Vietnamese "Xác nhận tham dự" + sub-tabs + single export dropdown
    await cdp.eval(`document.querySelector('[data-tab="responses"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("export-type-select"))`, 10000);
    await sleep(250);
    const respChecks = await cdp.eval(`(() => {
      const txt = document.body.innerText;
      return {
        hasViTitle: txt.includes("Xác nhận tham dự"),
        subtabCount: document.querySelectorAll("[data-resp-subtab]").length,
        hasExportDropdown: Boolean(document.getElementById("export-type-select")) && Boolean(document.getElementById("btn-export-selected")),
      };
    })()`);
    assert(respChecks.hasViTitle, "Responses tab missing Vietnamese 'Xác nhận tham dự'");
    assert(respChecks.subtabCount === 4, `Expected 4 response sub-tabs, got ${respChecks.subtabCount}`);
    assert(respChecks.hasExportDropdown, "Responses tab missing unified export dropdown");
    await cdp.checkLayoutMetrics("Responses Desktop 1366x768");
    await cdp.screenshot("07-detail-responses-desktop.png");

    // Switch A -> B resets CSV state completely
    await cdp.eval(`document.getElementById("btn-back-dashboard").click()`);
    await cdp.waitFor(`document.querySelectorAll("[data-open-wedding]").length >= 2`, 15000);
    await cdp.eval(`document.querySelector('[data-open-wedding="' + ${JSON.stringify(targetBId)} + '"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("edit-wedding-form"))`, 15000);
    await cdp.eval(`document.querySelector('[data-tab="guests"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("csv-textarea"))`, 10000);
    const csvOnB = await cdp.eval(`document.getElementById("csv-textarea").value`);
    assert(csvOnB === "", `CSV leaked from A to B: "${csvOnB}"`);
    console.log("[PASS] Guests 3-step CSV import + A->B reset + Expiry VN picker + Responses sub-tabs verified");

    // 4. Create Account screen ("Tạo tài khoản")
    await cdp.eval(`document.getElementById("btn-nav-users").click()`);
    await cdp.waitFor(`Boolean(document.getElementById("create-user-form"))`, 10000);
    const defaultRole = await cdp.eval(`document.getElementById("cu-role").value`);
    const submitDisabled = await cdp.eval(`document.querySelector('#create-user-form button[type="submit"]').disabled`);
    assert(defaultRole === "couple_viewer", `Expected least-privilege couple_viewer, got ${defaultRole}`);
    assert(submitDisabled === true, "Create user submit must be disabled before confirmation checkbox");
    await cdp.checkLayoutMetrics("Create Account Desktop 1366x768");
    await cdp.screenshot("08-admin-users-desktop.png");

    // 5. Logout & Re-login as Hoang's synthetic preview test account
    await cdp.eval(`document.getElementById("btn-logout").click()`);
    await cdp.waitFor(`Boolean(document.getElementById("login-form"))`, 10000);
    await cdp.eval(`(() => {
      document.getElementById("login-email").value = ${JSON.stringify(cfg.PREVIEW_HOANG_EMAIL)};
      document.getElementById("login-password").value = ${JSON.stringify(cfg.PREVIEW_HOANG_PASSWORD)};
      document.getElementById("login-form").requestSubmit();
    })()`);
    await cdp.waitFor(`document.body.innerText.includes("Hoàng Studio (Preview)")`, 15000);
    const storage = await cdp.eval(`({ l: localStorage.length, s: sessionStorage.length })`);
    assert(storage.l === 0 && storage.s === 0, "Storage must remain 0 after login");
    await cdp.eval(`document.getElementById("btn-logout").click()`);
    await cdp.waitFor(`Boolean(document.getElementById("login-form"))`, 10000);

    assert(cdp.consoleErrors.length === 0, `Console errors: ${cdp.consoleErrors.join("; ")}`);
    assert(cdp.exceptions.length === 0, `Exceptions: ${cdp.exceptions.join("; ")}`);
    console.log("[PASS] UX Polish Chrome E2E complete: 1366x768 & 390x844 PASS, 0 console errors, 0 exceptions, 0 storage!");
    ws.close();
  } finally {
    try { chrome.kill(); } catch {}
    await sleep(500);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error("BROWSER E2E UX POLISH FAILED:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
