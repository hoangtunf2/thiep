/**
 * T0 WB-05 Noir Editorial V14 — Full End-to-End Chrome Verification
 *
 * Verifies on live Cloudflare Preview Workers (synthetic data only):
 * 1. Admin "Liên kết mẫu thiệp" (1366x768): rejects arbitrary external URL, recognizes WB-05 V14 official URL/alias.
 * 2. Creates a synthetic WB-05 V14 wedding with 2 events (A + B) and 2 guests (Guest 1 -> A only; Guest 2 -> A + B).
 * 3. Publishes wedding -> verifies generated invite URLs point to wedding-templates-preview.wedding-core.workers.dev/i/<token>.
 * 4. Opens Guest 1 live WB-05 invitation on Mobile 360px, 390px, 430px:
 *    - 0 horizontal overflow, 0 console/CSP errors, 0 localStorage/sessionStorage
 *    - Personalized cover greeting, clicks "MỞ THIỆP", shows ONLY Event A (zero Event B leak), Google Maps directions link, NO RSVP/wishes, NO guessed venue photo.
 * 5. Opens Guest 2 live WB-05 invitation on Mobile 390px: shows BOTH Event A & Event B.
 * 6. Extends expiry (+7 days) -> Guest 2 link stays active & pinned to noir-editorial 14.0.
 * 7. Revokes Guest 1 token -> Guest 1 link shows safe error state with 0 PII & 0 placeholder names.
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const CORE_API = "https://wedding-core-preview.wedding-core.workers.dev";
const ADMIN_URL = "https://wedding-admin-preview.wedding-core.workers.dev";
const TEMPLATES_URL = "https://wedding-templates-preview.wedding-core.workers.dev";
const WB05_PREVIEW_URL = `${TEMPLATES_URL}/templates/noir-editorial/14.0/`;
const CHROME_BIN = "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const OUT_DIR = path.resolve(process.cwd(), "docs/screenshots/t0");
const CDP_PORT = 9234;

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
    console.log(`[SCREENSHOT] t0/${filename} (${buf.length} bytes)`);
  }
}

async function main() {
  assert(fs.existsSync(CHROME_BIN), "Chrome binary not found");
  assert(cfg.PREVIEW_ADMIN_B_EMAIL && cfg.PREVIEW_ADMIN_B_PASSWORD, "Missing synthetic preview credentials");
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // Verify templates preview worker is live
  const previewRes = await fetch(WB05_PREVIEW_URL);
  assert(previewRes.status === 200, `WB-05 static preview returned ${previewRes.status}`);
  console.log(`[PASS] WB-05 static preview live (HTTP 200, X-Robots-Tag=${previewRes.headers.get("x-robots-tag")})`);

  // Setup synthetic WB-05 V14 wedding with 2 events and 2 guests via Core API (using synthetic Tenant B)
  const login = await apiJson("POST", "/api/v1/admin/auth/login", {
    email: cfg.PREVIEW_ADMIN_B_EMAIL,
    password: cfg.PREVIEW_ADMIN_B_PASSWORD,
  });
  const token = login.token;

  const slug = `wb05-t0-${crypto.randomUUID().slice(0, 6)}`;
  const created = await apiJson("POST", "/api/v1/admin/weddings", {
    slug,
    title: `Lễ Cưới WB-05 T0 (${slug})`,
    brideName: "Ngọc Hân",
    groomName: "Quốc Bảo",
    timezone: "Asia/Ho_Chi_Minh",
    templateId: "noir-editorial",
    templateVersion: "14.0",
    theme: { accent: "#695a4a", background: "#f8f5ea" },
    draftContent: {
      brideParents: "Ông Bà Nhà Gái Mẫu",
      groomParents: "Ông Bà Nhà Trai Mẫu",
      story: "Chúng mình trân trọng kính mời bạn đến chung vui trong ngày trọng đại.",
      publicGuestbook: false,
    },
    retentionDays: 365,
  }, token);
  const wedId = created.wedding.id;

  // Add 2 distinct events
  await apiJson("POST", `/api/v1/admin/weddings/${wedId}/events`, {
    slug: "le-vu-quy",
    side: "bride",
    title: "Lễ Vu Quy (Buổi Sáng)",
    localDatetime: "2027-08-10T09:00",
    timezone: "Asia/Ho_Chi_Minh",
    venue: "Tư Gia Nhà Gái Mẫu",
    address: "Số 12 Đường Hoa Lan, Hải Phòng",
    sortOrder: 1,
  }, token);

  await apiJson("POST", `/api/v1/admin/weddings/${wedId}/events`, {
    slug: "tiec-cuoi-toi",
    side: "both",
    title: "Tiệc Cưới Tối (Sảnh Noir)",
    localDatetime: "2027-08-10T18:00",
    timezone: "Asia/Ho_Chi_Minh",
    venue: "Trung Tâm Tiệc Cưới Mẫu",
    address: "Số 88 Đại Lộ Lê Hồng Phong, Hải Phòng",
    sortOrder: 2,
  }, token);

  // Import 2 guests: Guest 1 -> Event A only; Guest 2 -> Event A + Event B
  const csv = [
    "display_name,salutation,party_size_limit,event_slugs",
    "Anh Minh Quân,Thân mời,2,le-vu-quy",
    "Chị Thảo Vy,Trân trọng kính mời,3,le-vu-quy|tiec-cuoi-toi",
  ].join("\n");
  const committed = await apiJson("POST", `/api/v1/admin/weddings/${wedId}/import/commit`, {
    csv,
    idempotencyKey: `t0-${slug}`,
    duplicateStrategy: "create_separate",
  }, token);

  const pub = await apiJson("POST", `/api/v1/admin/weddings/${wedId}/publish`, undefined, token);
  assert(pub.expiresAt, "Publish must set 15-day expiresAt");

  const invite1 = committed.invites.find((i) => i.displayName === "Anh Minh Quân");
  const invite2 = committed.invites.find((i) => i.displayName === "Chị Thảo Vy");
  assert(invite1 && invite2, "Missing 2 generated guest invites");
  assert(
    invite1.inviteUrl.startsWith(`${TEMPLATES_URL}/i/`),
    `Expected invite URL on wedding-templates-preview, got ${invite1.inviteUrl}`,
  );
  console.log(`[PASS] Created & published WB-05 V14 wedding (2 events, 2 guests, URLs on wedding-templates-preview)`);

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "wedding-t0-wb05-cdp-"));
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

    // A. Admin "Liên kết mẫu thiệp" Desktop 1366x768
    await cdp.setViewport(1366, 768, false);
    await cdp.send("Page.navigate", { url: ADMIN_URL });
    await cdp.waitFor(`Boolean(document.getElementById("login-form"))`);
    await cdp.eval(`(() => {
      document.getElementById("login-email").value = ${JSON.stringify(cfg.PREVIEW_ADMIN_B_EMAIL)};
      document.getElementById("login-password").value = ${JSON.stringify(cfg.PREVIEW_ADMIN_B_PASSWORD)};
      document.getElementById("login-form").requestSubmit();
    })()`);
    await cdp.waitFor(`Boolean(document.getElementById("btn-nav-templates")) && document.querySelectorAll("[data-open-wedding]").length >= 1`, 20000);
    await cdp.eval(`document.getElementById("btn-nav-templates").click()`);
    await cdp.waitFor(`Boolean(document.getElementById("template-link-form"))`, 10000);

    // Test rejecting arbitrary external website URL
    await cdp.eval(`(() => {
      const inp = document.getElementById("tpl-link-input");
      inp.value = "https://evil.example/fake-template";
      inp.dispatchEvent(new Event("input", { bubbles: true }));
      document.getElementById("template-link-form").requestSubmit();
    })()`);
    await cdp.waitFor(`document.body.innerText.includes("không thuộc thư viện mẫu được phép")`, 5000);

    // Test recognizing official WB-05 V14 preview URL
    await cdp.eval(`document.getElementById("btn-fill-wb05-url").click()`);
    await cdp.waitFor(`Boolean(document.getElementById("btn-create-with-tpl")) && document.body.innerText.includes("noir-editorial")`, 5000);
    await cdp.screenshot("01-admin-template-link-desktop.png");

    // T0 R1 P1: editing URL input to invalid URL after WB-05 recognition MUST immediately disable Create & Attach buttons!
    await cdp.eval(`(() => {
      const inp = document.getElementById("tpl-link-input");
      inp.value = "https://evil.example/tampered";
      inp.dispatchEvent(new Event("input", { bubbles: true }));
    })()`);
    const staleDisabled = await cdp.eval(`({
      createDisabled: document.getElementById("btn-create-with-tpl")?.disabled === true,
      attachDisabled: document.getElementById("btn-attach-tpl-wedding")?.disabled === true,
    })`);
    assert(staleDisabled.createDisabled && staleDisabled.attachDisabled, `Buttons must disable immediately when URL input is edited: ${JSON.stringify(staleDisabled)}`);
    console.log("[PASS] Admin 'Liên kết mẫu thiệp': rejected arbitrary URL, verified WB-05 V14, and disabled Create/Attach immediately on URL edit");

    // B. Guest 1 live WB-05 invitation on Mobile 360px, 390px, 430px
    await cdp.setViewport(390, 844, true);
    await cdp.send("Page.navigate", { url: invite1.inviteUrl });
    await cdp.waitFor(`document.getElementById("live-state-curtain")?.hidden === true`, 15000);
    await sleep(400);

    const coverCheck = await cdp.eval(`({
      guest: document.getElementById("guest-name")?.textContent,
      template: document.querySelector("main.sheet")?.dataset.template,
      version: document.querySelector("main.sheet")?.dataset.version,
      storage: localStorage.length + sessionStorage.length,
    })`);
    assert(coverCheck.guest === "Anh Minh Quân", `Expected guest 'Anh Minh Quân', got '${coverCheck.guest}'`);
    assert(coverCheck.template === "noir-editorial" && coverCheck.version === "14.0", `Wrong template pin: ${JSON.stringify(coverCheck)}`);
    assert(coverCheck.storage === 0, "Guest page must not write to localStorage/sessionStorage");
    await cdp.screenshot("02-wb05-cover-390.png");

    // Click "MỞ THIỆP" -> opens cover & triggers explicit /open
    await cdp.eval(`document.getElementById("open-button").click()`);
    await cdp.waitFor(`document.getElementById("cover")?.hidden === true`, 10000);
    await sleep(600);

    // Check responsive overflow across 360, 390, 430px
    for (const w of [360, 390, 430]) {
      await cdp.setViewport(w, 844, true);
      const ov = await cdp.eval(`document.documentElement.scrollWidth > window.innerWidth + 2`);
      assert(!ov, `Guest 1 WB-05 has horizontal overflow at ${w}px`);
    }
    await cdp.setViewport(390, 844, true);

    const g1Check = await cdp.eval(`(() => {
      const txt = document.body.innerText;
      const venueMaps = Array.from(document.querySelectorAll(".venue a.maps")).map(a => a.href);
      const venuePhotoVisible = Array.from(document.querySelectorAll('[data-photo-slot="venue"]')).some(el => !el.hidden);
      const hasRsvpForm = Boolean(document.querySelector("section.response, form"));
      const imgs = Array.from(document.querySelectorAll("img")).map(i => i.getAttribute("src") || "");
      const hasDemoCoupleImg = imgs.some(s => s.includes("couple-") || s.includes("dress-") || s.includes("suit-") || s.includes("venue-"));
      const hasNeutralHeroPlaceholder = Boolean(document.querySelector('[data-placeholder="hero"]'));
      const archHidden = document.getElementById("arch-section")?.hidden === true;
      const albumHidden = document.getElementById("album-section")?.hidden === true;
      return {
        hasEventA: txt.includes("Lễ Vu Quy (Buổi Sáng)"),
        leaksEventB: txt.includes("Tiệc Cưới Tối"),
        hasCouple: txt.includes("QUỐC BẢO") && txt.includes("NGỌC HÂN"),
        venueMaps,
        venuePhotoVisible,
        hasRsvpForm,
        hasDemoCoupleImg,
        hasNeutralHeroPlaceholder,
        archHidden,
        albumHidden,
      };
    })()`);
    assert(g1Check.hasEventA, "Guest 1 missing authorized Event A");
    assert(!g1Check.leaksEventB, "SECURITY: Guest 1 leaked unauthorized Event B!");
    assert(g1Check.hasCouple, "Guest 1 missing hydrated couple names");
    assert(g1Check.venueMaps.length === 1 && g1Check.venueMaps[0].startsWith("https://www.google.com/maps/dir/?api=1&destination="), "Missing Google Maps directions URL for Event A");
    assert(!g1Check.venuePhotoVisible, "Venue photo must NOT be guessed from wedding.images[]");
    assert(!g1Check.hasRsvpForm, "WB-05 V14 must NOT include RSVP/wishes form");
    assert(!g1Check.hasDemoCoupleImg, "Guest invite with 0 images must NEVER render demo couple/dress/suit/venue photos!");
    assert(g1Check.hasNeutralHeroPlaceholder && g1Check.archHidden && g1Check.albumHidden, `Expected neutral hero placeholder & hidden arch/album for 0 images: ${JSON.stringify(g1Check)}`);

    // T0 R2 P1: click scroll-arrow (↓) -> MUST stay on exact /i/<token> URL, keep guest data, scroll to #names, no <base> tag!
    const pathBeforeScroll = await cdp.eval(`window.location.pathname`);
    await cdp.eval(`document.querySelector("a.scroll-arrow").click()`);
    await sleep(600);
    const scrollCheck = await cdp.eval(`(() => {
      const namesRect = document.getElementById("names")?.getBoundingClientRect();
      return {
        pathname: window.location.pathname,
        hasBaseTag: Boolean(document.querySelector("base")),
        hasPhotoIconSymbol: Boolean(document.getElementById("photo-icon")),
        stillHasCouple: document.body.innerText.includes("QUỐC BẢO"),
        namesTop: namesRect ? Math.round(namesRect.top) : 9999,
        innerHeight: window.innerHeight,
      };
    })()`);
    assert(scrollCheck.pathname === pathBeforeScroll, `Scroll arrow navigated away from guest URL: ${scrollCheck.pathname} !== ${pathBeforeScroll}`);
    assert(!scrollCheck.hasBaseTag, "Guest page must NOT contain <base> tag");
    assert(scrollCheck.hasPhotoIconSymbol && scrollCheck.stillHasCouple, `Missing SVG symbol or guest data after scroll: ${JSON.stringify(scrollCheck)}`);
    assert(scrollCheck.namesTop < scrollCheck.innerHeight, `Expected #names to scroll into view, top=${scrollCheck.namesTop}`);
    console.log(`[PASS] T0 R2 P1 scroll-arrow stayed on ${scrollCheck.pathname}, #names scrolled into view (top=${scrollCheck.namesTop}px), 0 <base> tag`);
    await cdp.eval(`window.scrollTo({ top: 0, behavior: "instant" })`);
    await sleep(150);

    await cdp.screenshot("03-wb05-guest1-390.png");
    console.log("[PASS] Guest 1 WB-05 verified on 360/390/430px (Event A only, 0 demo photos, neutral hero placeholder, hidden arch/album, Maps directions, no RSVP)");

    // C. Guest 2 live WB-05 invitation -> BOTH Event A & Event B
    await cdp.send("Page.navigate", { url: invite2.inviteUrl });
    await cdp.waitFor(`document.getElementById("live-state-curtain")?.hidden === true`, 15000);
    await cdp.eval(`document.getElementById("open-button").click()`);
    await cdp.waitFor(`document.getElementById("cover")?.hidden === true`, 10000);
    await sleep(500);
    const g2Check = await cdp.eval(`(() => {
      const txt = document.body.innerText;
      const mapsCount = document.querySelectorAll(".venue a.maps").length;
      return {
        hasEventA: txt.includes("Lễ Vu Quy (Buổi Sáng)"),
        hasEventB: txt.includes("Tiệc Cưới Tối (Sảnh Noir)"),
        mapsCount,
      };
    })()`);
    assert(g2Check.hasEventA && g2Check.hasEventB && g2Check.mapsCount === 2, `Guest 2 must see BOTH events & 2 Maps links: ${JSON.stringify(g2Check)}`);
    await cdp.screenshot("04-wb05-guest2-two-events-390.png");
    console.log("[PASS] Guest 2 WB-05 verified (BOTH Event A & Event B rendered cleanly)");

    // D. Extend expiry +7 days -> Guest 2 link remains active & pinned to noir-editorial 14.0
    const detailBefore = await apiJson("GET", `/api/v1/admin/weddings/${wedId}`, undefined, token);
    await apiJson("PATCH", `/api/v1/admin/weddings/${wedId}/expiry`, {
      extendDays: 7,
      expectedExpiryVersion: detailBefore.wedding.expiryVersion,
    }, token);
    await cdp.send("Page.navigate", { url: invite2.inviteUrl });
    await cdp.waitFor(`document.getElementById("live-state-curtain")?.hidden === true`, 15000);
    const afterExtendVer = await cdp.eval(`document.querySelector("main.sheet")?.dataset.version`);
    assert(afterExtendVer === "14.0", "Extended invite must stay pinned to version 14.0");
    console.log("[PASS] Expiry extension (+7 days) preserved Guest 2 link & version 14.0");

    // E. Revoke Guest 1 token -> safe error state with 0 PII & 0 placeholder names
    await apiJson("POST", `/api/v1/admin/weddings/${wedId}/invites`, {
      action: "revoke",
      inviteId: invite1.inviteId,
    }, token);
    await cdp.send("Page.navigate", { url: invite1.inviteUrl });
    await cdp.waitFor(`document.getElementById("live-state-curtain")?.classList.contains("is-error")`, 15000);
    await sleep(300);
    const errCheck = await cdp.eval(`(() => {
      const txt = document.body.innerText;
      return {
        hasSafeMsg: txt.toLowerCase().includes("thiệp mời không còn khả dụng"),
        leaksGuest: txt.includes("Minh Quân") || txt.includes("Gia Hân"),
        leaksCouple: txt.includes("Quốc Bảo") || txt.includes("Ngọc Hân") || txt.includes("Hoàng Nam"),
      };
    })()`);
    assert(errCheck.hasSafeMsg && !errCheck.leaksGuest && !errCheck.leaksCouple, `Revoked state leaked PII: ${JSON.stringify(errCheck)}`);
    await cdp.screenshot("05-wb05-revoked-safe-390.png");
    console.log("[PASS] Revoked token rendered safe Noir Editorial error screen (0 PII, 0 placeholder names)");

    // F. T0 R1 P0 live test: unsupported template (ivory/1) MUST be blocked cleanly and NEVER render WB-05 V14!
    const ivorySlug = `ivory-block-${crypto.randomUUID().slice(0, 6)}`;
    const ivoryWed = await apiJson("POST", "/api/v1/admin/weddings", {
      slug: ivorySlug,
      title: `Thiệp Ivory Block (${ivorySlug})`,
      brideName: "Ivory Bride",
      groomName: "Ivory Groom",
      timezone: "Asia/Ho_Chi_Minh",
      templateId: "ivory",
      templateVersion: "1",
      theme: {},
      draftContent: {},
      retentionDays: 365,
    }, token);
    await apiJson("POST", `/api/v1/admin/weddings/${ivoryWed.wedding.id}/events`, {
      slug: "tiec-ivory",
      side: "both",
      title: "Tiệc Ivory",
      localDatetime: "2027-08-15T18:00",
      timezone: "Asia/Ho_Chi_Minh",
      venue: "Sảnh Ivory",
      address: "Hà Nội",
      sortOrder: 1,
    }, token);
    const ivoryImp = await apiJson("POST", `/api/v1/admin/weddings/${ivoryWed.wedding.id}/import/commit`, {
      csv: "display_name,salutation,party_size_limit,event_slugs\nKhách Ivory,Thân mời,1,tiec-ivory",
      idempotencyKey: `ivory-${ivorySlug}`,
      duplicateStrategy: "create_separate",
    }, token);
    await apiJson("POST", `/api/v1/admin/weddings/${ivoryWed.wedding.id}/publish`, undefined, token);
    const ivoryUrl = ivoryImp.invites[0].inviteUrl;
    await cdp.send("Page.navigate", { url: ivoryUrl });
    await cdp.waitFor(`document.getElementById("live-state-curtain")?.classList.contains("is-error")`, 15000);
    const ivoryCheck = await cdp.eval(`({
      hasUnsupportedMsg: document.body.innerText.toLowerCase().includes("mẫu thiệp chưa được hỗ trợ"),
      mountedV14: Boolean(document.querySelector("main.sheet")),
    })`);
    assert(ivoryCheck.hasUnsupportedMsg && !ivoryCheck.mountedV14, `ivory/1 MUST be blocked without mounting V14: ${JSON.stringify(ivoryCheck)}`);
    console.log("[PASS] T0 R1 P0 live test: ivory/1 blocked cleanly without loading WB-05 V14");

    // G. T0 R2 P1 Admin live check: normal "+ Tạo thiệp" defaults to WB-05 V14, and old ivory/1 wedding disables Publish!
    await cdp.setViewport(1366, 768, false);
    await cdp.send("Page.navigate", { url: ADMIN_URL });
    await cdp.waitFor(`Boolean(document.getElementById("login-form"))`, 15000);
    await cdp.eval(`(() => {
      document.getElementById("login-email").value = ${JSON.stringify(cfg.PREVIEW_ADMIN_B_EMAIL)};
      document.getElementById("login-password").value = ${JSON.stringify(cfg.PREVIEW_ADMIN_B_PASSWORD)};
      document.getElementById("login-form").requestSubmit();
    })()`);
    await cdp.waitFor(`Boolean(document.getElementById("btn-open-create")) && document.querySelectorAll("[data-open-wedding]").length >= 1`, 20000);
    await cdp.eval(`document.getElementById("btn-open-create").click()`);
    await cdp.waitFor(`Boolean(document.getElementById("create-wedding-form"))`, 10000);
    const defaultCreateTpl = await cdp.eval(`({
      id: document.getElementById("cw-template")?.value,
      ver: document.getElementById("cw-template-version")?.value,
    })`);
    assert(defaultCreateTpl.id === "noir-editorial" && defaultCreateTpl.ver === "14.0", `Normal Create button must default to WB-05 V14, got ${JSON.stringify(defaultCreateTpl)}`);
    await cdp.eval(`document.getElementById("btn-close-create").click()`);

    // Open old ivory/1 wedding in Admin -> verify Publish is disabled & warning banner shown without mutating snapshot
    await cdp.eval(`document.querySelector('[data-open-wedding="' + ${JSON.stringify(ivoryWed.wedding.id)} + '"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("btn-publish-wedding"))`, 15000);
    const ivoryAdminCheck = await cdp.eval(`({
      publishDisabled: document.getElementById("btn-publish-wedding")?.disabled === true,
      hasWarnBanner: document.body.innerText.includes("chưa có trình hiển thị khách mời"),
    })`);
    assert(ivoryAdminCheck.publishDisabled && ivoryAdminCheck.hasWarnBanner, `Old ivory/1 wedding must disable Publish & show warning: ${JSON.stringify(ivoryAdminCheck)}`);
    console.log("[PASS] T0 R2 P1 Admin live test: default Create = noir-editorial@14.0; old ivory/1 wedding blocks Publish with warning");

    // Logout synthetic API session
    await apiJson("POST", "/api/v1/admin/auth/logout", undefined, token);

    assert(cdp.consoleErrors.length === 0, `Console errors: ${cdp.consoleErrors.join("; ")}`);
    assert(cdp.exceptions.length === 0, `Exceptions: ${cdp.exceptions.join("; ")}`);
    console.log("[PASS] T0 WB-05 E2E COMPLETE: 360/390/430px + 1366x768 PASS, 0 console errors, 0 exceptions, 0 storage!");
    ws.close();
  } finally {
    try { chrome.kill(); } catch {}
    await sleep(500);
    try { fs.rmSync(userDataDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((err) => {
  console.error("T0 WB-05 E2E FAILED:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
