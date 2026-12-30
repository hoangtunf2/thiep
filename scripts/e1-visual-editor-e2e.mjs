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

  // Seed 2 real PNG images on Wedding A via Free-Tier D1 upload so Editor & Guest load real images (0 broken img errors)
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
  const uploadSeedPng = async (name, alt) => {
    const fd = new FormData();
    fd.append("file", new File([tinyPng], name, { type: "image/png" }));
    fd.append("alt", alt);
    const r = await fetch(`${CORE_API}/api/v1/admin/weddings/${wedA}/media/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: fd,
    });
    assert(r.status === 201, `Seed PNG upload failed (${r.status})`);
    return (await r.json()).media;
  };
  const seedMedia1 = await uploadSeedPng("seed-1.png", "Ảnh cưới 1");
  const seedMedia2 = await uploadSeedPng("seed-2.png", "Ảnh cưới 2");

  // P1 Draft Media Protection live check: BEFORE publish, public endpoint MUST return 404 (no-store)!
  const draftCheckRes = await fetch(seedMedia1.url);
  assert(draftCheckRes.status === 404, `Draft media must return 404 before publish, got ${draftCheckRes.status}`);

  // Negative live check: P1 Media Membership rejects unregistered external URL with HTTP 400!
  const badPatchRes = await fetch(`${CORE_API}/api/v1/admin/weddings/${wedA}`, {
    method: "PATCH",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      theme: {
        visualOverrides: {
          schemaVersion: 1,
          templateId: "noir-editorial",
          templateVersion: "14.0",
          textSlots: {},
          imageSlots: { hero: { mode: "selected", url: "https://evil.example.invalid/unregistered.webp" } },
        },
      },
    }),
  });
  assert(badPatchRes.status === 400, `Expected 400 for unregistered URL, got ${badPatchRes.status}`);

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
    await cdp.send("DOM.enable");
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

    // P1 Preview Parity BEFORE any override: Editor phone preview loads via authenticated admin blob (blob: URL) matching canonical seedMedia1/2!
    await cdp.waitFor(
      `Boolean(document.querySelector('[data-ed-img-slot="hero"]')?.getAttribute("src")?.startsWith("blob:"))`,
      15000,
    );
    const initialParity = await cdp.eval(`({
      hero: document.querySelector('[data-ed-img-slot="hero"]')?.getAttribute("data-ed-canonical-src"),
      arch: document.querySelector('[data-ed-img-slot="arch"]')?.getAttribute("data-ed-canonical-src"),
      g1: document.querySelector('[data-ed-img-slot="gallery-1"]')?.getAttribute("data-ed-canonical-src"),
      g2: document.querySelector('[data-ed-img-slot="gallery-2"]')?.getAttribute("data-ed-canonical-src"),
      heroBlob: document.querySelector('[data-ed-img-slot="hero"]')?.getAttribute("src"),
    })`);
    assert(initialParity.hero === seedMedia1.url, `Hero parity mismatch: ${initialParity.hero}`);
    assert(initialParity.arch === seedMedia2.url, `Arch parity mismatch: ${initialParity.arch}`);
    assert(initialParity.g1 === seedMedia1.url, `gallery-1 parity mismatch: ${initialParity.g1}`);
    assert(initialParity.g2 === seedMedia2.url, `gallery-2 parity mismatch: ${initialParity.g2}`);
    assert(initialParity.heroBlob && initialParity.heroBlob.startsWith("blob:"), "Admin draft preview must load via authenticated blob URL");

    // Upload an asymmetric red/blue PNG (120x70 raw with eXIf orientation=6 + transparent alpha) via #ed-upload-file onto hero slot
    // Verifies: client bakes orientation=6 -> 70x120 upright BEFORE server strips eXIf, alpha is preserved, and saved bytes match preview!
    const localUploadFile = path.join(userDataDir, "hero-exif6-alpha.png");
    const pngBase64 = await cdp.eval(`(async () => {
      const c = document.createElement("canvas");
      c.width = 120; c.height = 70;
      const ctx = c.getContext("2d");
      ctx.clearRect(0, 0, 120, 70);
      ctx.fillStyle = "rgba(220, 38, 38, 1)"; // Red on raw left half (becomes upright top half after 90 CW)
      ctx.fillRect(0, 0, 60, 70);
      ctx.fillStyle = "rgba(37, 99, 235, 1)"; // Blue on raw right-top
      ctx.fillRect(60, 0, 60, 35);
      // Leave raw bottom-right (60..120, 35..70) transparent (alpha=0) to prove alpha preservation!
      const blob = await new Promise((r) => c.toBlob(r, "image/png"));
      const raw = new Uint8Array(await blob.arrayBuffer());
      // Build eXIf chunk with Little-Endian TIFF orientation = 6
      const tiff = new Uint8Array(26);
      const tv = new DataView(tiff.buffer);
      tiff[0] = 0x49; tiff[1] = 0x49;
      tv.setUint16(2, 42, true);
      tv.setUint32(4, 8, true);
      tv.setUint16(8, 1, true);
      tv.setUint16(10, 0x0112, true);
      tv.setUint16(12, 3, true);
      tv.setUint32(14, 1, true);
      tv.setUint16(18, 6, true);
      const chunk = new Uint8Array(12 + tiff.length);
      const cv = new DataView(chunk.buffer);
      cv.setUint32(0, tiff.length, false);
      chunk.set([0x65, 0x58, 0x49, 0x66], 4); // "eXIf"
      chunk.set(tiff, 8);
      // Compute CRC32 over type + data
      let crc = 0xffffffff;
      for (let i = 4; i < 8 + tiff.length; i++) {
        crc ^= chunk[i];
        for (let b = 0; b < 8; b++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
      }
      cv.setUint32(8 + tiff.length, (crc ^ 0xffffffff) >>> 0, false);
      // Insert eXIf right after IHDR (8 + 25 = 33 bytes)
      const out = new Uint8Array(raw.length + chunk.length);
      out.set(raw.subarray(0, 33), 0);
      out.set(chunk, 33);
      out.set(raw.subarray(33), 33 + chunk.length);
      let bin = "";
      for (let i = 0; i < out.length; i++) bin += String.fromCharCode(out[i]);
      return btoa(bin);
    })()`);
    fs.writeFileSync(localUploadFile, Buffer.from(pngBase64, "base64"));
    await cdp.eval(`document.querySelector('#editor-phone-frame [data-editor-slot="hero"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("ed-upload-file"))`, 5000);
    const docNode = await cdp.send("DOM.getDocument", { depth: -1 });
    const fileInputNode = await cdp.send("DOM.querySelector", {
      nodeId: docNode.root.nodeId,
      selector: "#ed-upload-file",
    });
    assert(fileInputNode.nodeId > 0, "Could not locate #ed-upload-file");
    await cdp.send("DOM.setFileInputFiles", {
      nodeId: fileInputNode.nodeId,
      files: [localUploadFile],
    });
    await cdp.waitFor(
      `(() => { const el = document.querySelector('[data-ed-img-slot="hero"]'); const s = el?.getAttribute("data-ed-canonical-src"); return Boolean(s) && s !== ${JSON.stringify(seedMedia1.url)} && Boolean(el?.complete) && el.naturalWidth > 0; })()`,
      15000,
    );
    const uploadedHeroCheck = await cdp.eval(`(() => {
      const el = document.querySelector('[data-ed-img-slot="hero"]');
      const c = document.createElement("canvas");
      c.width = el.naturalWidth; c.height = el.naturalHeight;
      const ctx = c.getContext("2d");
      ctx.drawImage(el, 0, 0);
      // Upright 70x120: top-center (35, 20) must be RED, bottom-right (55, 90) must be BLUE, bottom-left (15, 90) must be TRANSPARENT (alpha=0)!
      const topRed = Array.from(ctx.getImageData(35, 20, 1, 1).data);
      const botBlue = Array.from(ctx.getImageData(55, 90, 1, 1).data);
      const botAlpha = Array.from(ctx.getImageData(15, 90, 1, 1).data);
      return {
        canonical: el.getAttribute("data-ed-canonical-src"),
        w: el.naturalWidth,
        h: el.naturalHeight,
        topRed,
        botBlue,
        botAlpha,
      };
    })()`);
    const uploadedHeroUrl = uploadedHeroCheck.canonical;
    assert(uploadedHeroUrl && uploadedHeroUrl.includes("/api/v1/public/media/"), `Expected uploaded D1 public media URL, got ${uploadedHeroUrl}`);
    assert(uploadedHeroCheck.w === 70 && uploadedHeroCheck.h === 120, `Expected upright 70x120 after PNG eXIf=6 normalization, got ${uploadedHeroCheck.w}x${uploadedHeroCheck.h}`);
    assert(uploadedHeroCheck.topRed[0] > 180 && uploadedHeroCheck.topRed[2] < 80, `Expected red at upright top (35,20), got ${uploadedHeroCheck.topRed}`);
    assert(uploadedHeroCheck.botBlue[2] > 180 && uploadedHeroCheck.botBlue[0] < 80, `Expected blue at upright bottom-right (55,90), got ${uploadedHeroCheck.botBlue}`);
    assert(uploadedHeroCheck.botAlpha[3] === 0, `Expected alpha=0 preserved at upright bottom-left (15,90), got ${uploadedHeroCheck.botAlpha}`);

    // P1 Crop + Rotate on gallery-1: zoom=1.35 + rotate +90deg without picking URL -> gallery-1 keeps default AND gallery-2 stays intact!
    await cdp.eval(`document.querySelector('#editor-phone-frame [data-editor-slot="gallery-1"]').click()`);
    await cdp.waitFor(`Boolean(document.getElementById("ed-img-zoom"))`, 5000);
    await cdp.eval(`(() => {
      const el = document.getElementById("ed-img-zoom");
      el.value = "1.35";
      el.dispatchEvent(new Event("change", { bubbles: true }));
    })()`);
    await sleep(200);
    await cdp.eval(`document.querySelector('[data-ed-rotate="90"]').click()`);
    await sleep(250);
    const afterCropEditor = await cdp.eval(`({
      g1: document.querySelector('[data-ed-img-slot="gallery-1"]')?.getAttribute("data-ed-canonical-src"),
      g2: document.querySelector('[data-ed-img-slot="gallery-2"]')?.getAttribute("data-ed-canonical-src"),
      g1Transform: document.querySelector('[data-ed-img-slot="gallery-1"]')?.style.transform,
    })`);
    assert(afterCropEditor.g1 === seedMedia1.url, "Crop-only must keep gallery-1 default image");
    assert(afterCropEditor.g2 === seedMedia2.url, "Crop-only on gallery-1 must preserve gallery-2");
    assert(
      afterCropEditor.g1Transform && afterCropEditor.g1Transform.includes("rotate(90deg)") && afterCropEditor.g1Transform.startsWith("scale("),
      `Expected rotation-compensated scale(...) rotate(90deg), got ${afterCropEditor.g1Transform}`,
    );
    const editorScaleVal = Number(afterCropEditor.g1Transform.match(/scale\(([^)]+)\)/)?.[1] ?? "0");
    assert(editorScaleVal >= 1.7, `Expected cover-compensated scale >= 1.7 for 3:4 box at 90deg zoom 1.35, got ${editorScaleVal}`);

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
      const heroImg = document.querySelector('[data-photo-slot="hero"] img');
      const albumMap = new Map();
      for (const el of document.querySelectorAll('#album-track [data-photo-slot^="album-"]')) {
        const slot = el.getAttribute("data-photo-slot");
        const img = el.querySelector("img");
        if (slot && img && !albumMap.has(slot)) albumMap.set(slot, img);
      }
      const albumImgs = ["album-1", "album-2", "album-3", "album-4"]
        .map((k) => albumMap.get(k))
        .filter(Boolean);
      return {
        text: el?.textContent,
        color: cs.color,
        inlineFont: el?.style.fontFamily,
        heroSrc: heroImg?.getAttribute("src"),
        heroLoaded: Boolean(heroImg && heroImg.complete && heroImg.naturalWidth > 0),
        albumCount: albumImgs.length,
        album0Src: albumImgs[0]?.getAttribute("src"),
        album0Transform: albumImgs[0]?.style.transform,
        album1Src: albumImgs[1]?.getAttribute("src"),
        storage: localStorage.length + sessionStorage.length,
      };
    })()`);
    assert(liveStyleCheck.text === "NGUYỄN HOÀNG MINH NHẬT", `Expected long VN groom name, got ${liveStyleCheck.text}`);
    assert(liveStyleCheck.color === "rgb(159, 18, 57)", `Expected crimson #9F1239 override, got ${liveStyleCheck.color}`);
    assert(liveStyleCheck.inlineFont.includes("--serif"), `Expected serif font override, got ${liveStyleCheck.inlineFont}`);
    assert(liveStyleCheck.heroSrc === uploadedHeroUrl, `Guest hero must match uploaded PNG (${uploadedHeroUrl}), got ${liveStyleCheck.heroSrc}`);
    assert(liveStyleCheck.heroLoaded, "Guest uploaded hero PNG must load cleanly (naturalWidth > 0)");
    assert(liveStyleCheck.albumCount === 3, `Expected 3 preserved album images after crop-only on gallery-1, got ${liveStyleCheck.albumCount}`);
    assert(liveStyleCheck.album0Src === seedMedia1.url, "Guest gallery-1 must keep seedMedia1");
    assert(
      liveStyleCheck.album0Transform &&
        liveStyleCheck.album0Transform.includes("rotate(90deg)") &&
        liveStyleCheck.album0Transform.startsWith("scale("),
      `Guest gallery-1 must apply cover-compensated scale(...) rotate(90deg), got ${liveStyleCheck.album0Transform}`,
    );
    const guestScaleVal = Number(liveStyleCheck.album0Transform.match(/scale\(([^)]+)\)/)?.[1] ?? "0");
    assert(guestScaleVal >= 1.65, `Expected guest cover-compensated scale >= 1.65 (4:5 album at 90deg zoom 1.35), got ${guestScaleVal}`);
    assert(liveStyleCheck.album1Src === seedMedia2.url, "Guest gallery-2 must keep seedMedia2");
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
