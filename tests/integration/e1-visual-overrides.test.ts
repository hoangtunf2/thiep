import { describe, expect, it } from "vitest";
import { env, exports } from "cloudflare:workers";
import { runLifecycleCleanup } from "../../src/security/rate-limit";

const BASE = "http://127.0.0.1:8787";
const BOOTSTRAP_KEY = "test-bootstrap-key-0123456789";

// Minimal valid 1x1 PNG binary (magic bytes: 89 50 4E 47 0D 0A 1A 0A)
const TINY_PNG_BYTES = new Uint8Array([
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

// Minimal JPEG with an APP1 EXIF/GPS segment containing a secret GPS string to verify server-side metadata stripping
function buildJpegWithExifGps(): Uint8Array {
  const exifPayload = new TextEncoder().encode("Exif\0\0GPS_LAT_20.8449_LON_106.6881");
  const segLen = 2 + exifPayload.byteLength;
  const out = new Uint8Array(2 + 2 + segLen + 4 + 2);
  let p = 0;
  out[p++] = 0xff; out[p++] = 0xd8; // SOI
  out[p++] = 0xff; out[p++] = 0xe1; // APP1 (EXIF)
  out[p++] = (segLen >> 8) & 0xff; out[p++] = segLen & 0xff;
  out.set(exifPayload, p); p += exifPayload.byteLength;
  out[p++] = 0xff; out[p++] = 0xda; out[p++] = 0x00; out[p++] = 0x02; // SOS
  out[p++] = 0xff; out[p++] = 0xd9; // EOI
  return out;
}

async function bootstrapAndLogin(email: string, password: string) {
  const bRes = await exports.default.fetch(`${BASE}/api/v1/admin/auth/bootstrap`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Bootstrap-Key": BOOTSTRAP_KEY,
    },
    body: JSON.stringify({ email, displayName: "E1 Studio", password, role: "studio_admin" }),
  });
  expect(bRes.status).toBe(201);

  const lRes = await exports.default.fetch(`${BASE}/api/v1/admin/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  expect(lRes.status).toBe(200);
  return (await lRes.json()) as { token: string };
}

describe("E1 Visual Editor — Media Membership, File Upload, Tenant Isolation & Immutable Snapshots", () => {
  it("enforces media ownership (rejects private/foreign/unregistered URLs), supports D1 file upload + expiry purge, and keeps published snapshots immutable", async () => {
    const admin = await bootstrapAndLogin("e1-studio@example.invalid", "StrongPass123!");
    const authHeaders = {
      Authorization: `Bearer ${admin.token}`,
      "Content-Type": "application/json",
    };

    const createA = await exports.default.fetch(`${BASE}/api/v1/admin/weddings`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        slug: "e1-wed-a",
        title: "Thiệp A",
        brideName: "Minh Thư",
        groomName: "Gia Huy",
        templateId: "noir-editorial",
        templateVersion: "14.0",
      }),
    });
    expect(createA.status).toBe(201);
    const wedA = ((await createA.json()) as { wedding: { id: string } }).wedding.id;

    const createB = await exports.default.fetch(`${BASE}/api/v1/admin/weddings`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        slug: "e1-wed-b",
        title: "Thiệp B",
        brideName: "Khánh Linh",
        groomName: "Đức Anh",
        templateId: "noir-editorial",
        templateVersion: "14.0",
      }),
    });
    expect(createB.status).toBe(201);
    const wedB = ((await createB.json()) as { wedding: { id: string } }).wedding.id;

    // Register public & private media on A, and public media on B
    const addPubA = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}/media`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        objectKey: "a-hero-pub",
        url: "https://cdn.example.invalid/a-hero.webp",
        alt: "Ảnh A",
        sortOrder: 1,
        visibility: "public",
      }),
    });
    expect(addPubA.status).toBe(201);
    const pubAMediaId = ((await addPubA.json()) as { media: { id: string } }).media.id;

    const addPrivA = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}/media`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        objectKey: "a-priv-secret",
        url: "https://cdn.example.invalid/a-private.webp",
        alt: "Ảnh riêng tư A",
        sortOrder: 2,
        visibility: "private",
      }),
    });
    expect(addPrivA.status).toBe(201);

    const addPubB = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedB}/media`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        objectKey: "b-hero-pub",
        url: "https://cdn.example.invalid/b-hero.webp",
        alt: "Ảnh B",
        sortOrder: 1,
        visibility: "public",
      }),
    });
    expect(addPubB.status).toBe(201);

    // Upload real PNG & EXIF-bearing JPEG from computer to Wedding A (while DRAFT)
    const uploadForm = new FormData();
    uploadForm.append("file", new File([TINY_PNG_BYTES], "couple-upload.png", { type: "image/png" }));
    uploadForm.append("alt", "Ảnh tải từ máy");
    const uploadRes = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}/media/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${admin.token}` },
      body: uploadForm,
    });
    expect(uploadRes.status).toBe(201);
    const uploaded = (await uploadRes.json()) as {
      media: { id: string; url: string; alt: string };
      contentType: string;
      byteSize: number;
    };
    expect(uploaded.contentType).toBe("image/png");
    expect(uploaded.byteSize).toBe(TINY_PNG_BYTES.byteLength);
    expect(uploaded.media.url).toContain(`/api/v1/public/media/${wedA}/${uploaded.media.id}`);

    // Upload JPEG with EXIF/GPS -> server MUST strip GPS/EXIF bytes before saving!
    const exifForm = new FormData();
    exifForm.append("file", new File([buildJpegWithExifGps()], "camera-gps.jpg", { type: "image/jpeg" }));
    exifForm.append("alt", "Ảnh chụp có GPS");
    const exifUploadRes = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}/media/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${admin.token}` },
      body: exifForm,
    });
    expect(exifUploadRes.status).toBe(201);
    const exifUploaded = (await exifUploadRes.json()) as { media: { id: string; url: string } };

    // P1 Draft Media Protection: BEFORE publish, public endpoint MUST return 404 (no-store)!
    const draftPublicRes = await exports.default.fetch(uploaded.media.url);
    expect(draftPublicRes.status).toBe(404);
    expect(draftPublicRes.headers.get("Cache-Control")).toContain("no-store");

    // Authenticated Admin draft blob preview: 401 unauth, 200 with valid Bearer + membership (private, no-store)
    const unauthPreview = await exports.default.fetch(
      `${BASE}/api/v1/admin/weddings/${wedA}/media/${exifUploaded.media.id}/blob`,
    );
    expect(unauthPreview.status).toBe(401);

    const authPreview = await exports.default.fetch(
      `${BASE}/api/v1/admin/weddings/${wedA}/media/${exifUploaded.media.id}/blob`,
      { headers: { Authorization: `Bearer ${admin.token}` } },
    );
    expect(authPreview.status).toBe(200);
    expect(authPreview.headers.get("Content-Type")).toBe("image/jpeg");
    expect(authPreview.headers.get("Cache-Control")).toContain("no-store");
    expect(authPreview.headers.get("X-Content-Type-Options")).toBe("nosniff");
    const strippedJpegBytes = new Uint8Array(await authPreview.arrayBuffer());
    expect(strippedJpegBytes[0]).toBe(0xff);
    expect(strippedJpegBytes[1]).toBe(0xd8);
    expect(new TextDecoder().decode(strippedJpegBytes)).not.toContain("GPS_LAT_20.8449");

    // Reject fake/non-image upload (SVG disguised as PNG) & oversized (>512 KB) upload
    const badMimeForm = new FormData();
    badMimeForm.append("file", new File(["<svg><script>alert(1)</script></svg>"], "evil.png", { type: "image/png" }));
    const badMimeRes = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}/media/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${admin.token}` },
      body: badMimeForm,
    });
    expect(badMimeRes.status).toBe(400);

    const bigForm = new FormData();
    bigForm.append("file", new File([new Uint8Array(513 * 1024)], "too-big.png", { type: "image/png" }));
    const bigRes = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}/media/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${admin.token}` },
      body: bigForm,
    });
    expect(bigRes.status).toBe(400);

    await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}/events`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        slug: "tiec-a",
        side: "both",
        title: "Tiệc Cưới A",
        localDatetime: "2027-08-10T18:00",
        timezone: "Asia/Ho_Chi_Minh",
        venue: "Sảnh A",
        address: "Hải Phòng",
        sortOrder: 1,
      }),
    });

    const impA = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}/import/commit`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        csv: "display_name,salutation,party_size_limit,event_slugs\nKhách A1,Thân mời,2,tiec-a",
        idempotencyKey: "e1-imp-a",
        duplicateStrategy: "create_separate",
      }),
    });
    expect(impA.status).toBe(201);
    const tokenA = (
      (await impA.json()) as { invites: Array<{ inviteUrl: string }> }
    ).invites[0]!.inviteUrl.split("/i/")[1]!;

    // Reject invalid overrides: unknown slot ("venue"), out-of-range fontSizeScale, unsafe URL
    const badSlot = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        theme: {
          visualOverrides: {
            schemaVersion: 1,
            templateId: "noir-editorial",
            templateVersion: "14.0",
            textSlots: {},
            imageSlots: { venue: { url: "https://cdn.example.invalid/a-hero.webp" } },
          },
        },
      }),
    });
    expect(badSlot.status).toBe(400);

    const badScale = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        theme: {
          visualOverrides: {
            schemaVersion: 1,
            templateId: "noir-editorial",
            templateVersion: "14.0",
            textSlots: { "hero.groom": { fontSizeScale: 3.5 } },
            imageSlots: {},
          },
        },
      }),
    });
    expect(badScale.status).toBe(400);

    const badImgUrl = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        theme: {
          visualOverrides: {
            schemaVersion: 1,
            templateId: "noir-editorial",
            templateVersion: "14.0",
            textSlots: {},
            imageSlots: { hero: { url: "javascript:alert(1)" } },
          },
        },
      }),
    });
    expect(badImgUrl.status).toBe(400);

    // P1 Media Membership: reject private media of A, foreign media of B, and unregistered external URL!
    for (const forbiddenUrl of [
      "https://cdn.example.invalid/a-private.webp",
      "https://cdn.example.invalid/b-hero.webp",
      "https://evil.example.invalid/unregistered.webp",
    ]) {
      const res = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}`, {
        method: "PATCH",
        headers: authHeaders,
        body: JSON.stringify({
          theme: {
            visualOverrides: {
              schemaVersion: 1,
              templateId: "noir-editorial",
              templateVersion: "14.0",
              textSlots: {},
              imageSlots: { hero: { mode: "selected", url: forbiddenUrl } },
            },
          },
        }),
      });
      expect(res.status).toBe(400);
    }

    // Reject out-of-range rotate (> 180)
    const badRotate = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        theme: {
          visualOverrides: {
            schemaVersion: 1,
            templateId: "noir-editorial",
            templateVersion: "14.0",
            textSlots: {},
            imageSlots: { hero: { mode: "unset", rotate: 270 } },
          },
        },
      }),
    });
    expect(badRotate.status).toBe(400);

    // Save valid visualOverrides on Wedding A using A's registered & uploaded public media + crop/rotate gallery-1
    const patchOk = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        theme: {
          accent: "#695A4A",
          visualOverrides: {
            schemaVersion: 1,
            templateId: "noir-editorial",
            templateVersion: "14.0",
            textSlots: {
              "hero.groom": { fontFamily: "serif", fontSizeScale: 1.15, color: "#9F1239", offsetY: -6 },
              "names.headline": { customText: "<b>HÂN HẠNH ĐÓN TIẾP</b>" },
            },
            imageSlots: {
              hero: { mode: "selected", mediaId: pubAMediaId, posX: 40, posY: 30, zoom: 1.2, rotate: -15 },
              arch: { mode: "selected", mediaId: uploaded.media.id, posX: 50, posY: 50, zoom: 1, rotate: 90 },
              "gallery-1": { mode: "unset", posX: 30, posY: 40, zoom: 1.3, rotate: 0 },
            },
          },
        },
      }),
    });
    expect(patchOk.status).toBe(200);

    // Wedding B MUST be completely unaffected!
    const detailB = (await (
      await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedB}`, { headers: authHeaders })
    ).json()) as { wedding: { theme: Record<string, unknown> } };
    expect(detailB.wedding.theme.visualOverrides).toBeUndefined();

    // Publish Wedding A -> public media endpoint NOW serves published image with Cache-Control: no-store!
    const pub1 = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}/publish`, {
      method: "POST",
      headers: authHeaders,
    });
    expect(pub1.status).toBe(200);

    const servePublished = await exports.default.fetch(uploaded.media.url);
    expect(servePublished.status).toBe(200);
    expect(servePublished.headers.get("Content-Type")).toBe("image/png");
    expect(servePublished.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(servePublished.headers.get("Cache-Control")).toBe("no-store");

    // Upload a NEW draft image AFTER publish (without republishing) -> public endpoint MUST return 404!
    const postPubForm = new FormData();
    postPubForm.append("file", new File([TINY_PNG_BYTES], "draft-after-pub.png", { type: "image/png" }));
    postPubForm.append("alt", "Ảnh nháp mới");
    const postPubRes = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}/media/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${admin.token}` },
      body: postPubForm,
    });
    expect(postPubRes.status).toBe(201);
    const postPubUploaded = (await postPubRes.json()) as { media: { id: string; url: string } };
    expect((await exports.default.fetch(postPubUploaded.media.url)).status).toBe(404);
    expect(
      (
        await exports.default.fetch(
          `${BASE}/api/v1/admin/weddings/${wedA}/media/${postPubUploaded.media.id}/blob`,
          { headers: { Authorization: `Bearer ${admin.token}` } },
        )
      ).status,
    ).toBe(200);

    const resolve1 = (await (
      await exports.default.fetch(`${BASE}/api/v1/public/invitation/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: tokenA }),
      })
    ).json()) as {
      wedding: {
        template: { id: string; version: string };
        theme: {
          visualOverrides: {
            textSlots: Record<string, { color?: string; customText?: string }>;
            imageSlots: Record<string, { mode?: string; mediaId?: string; url?: string }>;
          };
        };
      };
    };
    expect(resolve1.wedding.template).toEqual({ id: "noir-editorial", version: "14.0" });
    expect(resolve1.wedding.theme.visualOverrides.textSlots["hero.groom"]?.color).toBe("#9F1239");
    expect(resolve1.wedding.theme.visualOverrides.textSlots["names.headline"]?.customText).toBe(
      "HÂN HẠNH ĐÓN TIẾP",
    );
    expect(resolve1.wedding.theme.visualOverrides.imageSlots.hero?.url).toBe(
      "https://cdn.example.invalid/a-hero.webp",
    );
    expect(resolve1.wedding.theme.visualOverrides.imageSlots.arch?.mediaId).toBe(uploaded.media.id);
    expect(resolve1.wedding.theme.visualOverrides.imageSlots["gallery-1"]?.mode).toBe("unset");

    // Edit draft visualOverrides on A WITHOUT publishing -> published guest link MUST stay immutable!
    await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        theme: {
          accent: "#695A4A",
          visualOverrides: {
            schemaVersion: 1,
            templateId: "noir-editorial",
            templateVersion: "14.0",
            textSlots: { "hero.groom": { color: "#1E293B" } },
            imageSlots: {},
          },
        },
      }),
    });

    const resolveAfterDraftEdit = (await (
      await exports.default.fetch(`${BASE}/api/v1/public/invitation/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: tokenA }),
      })
    ).json()) as {
      wedding: {
        theme: { visualOverrides: { textSlots: Record<string, { color?: string }> } };
      };
    };
    expect(resolveAfterDraftEdit.wedding.theme.visualOverrides.textSlots["hero.groom"]?.color).toBe(
      "#9F1239",
    );

    // Expiry -> 404; Extend (gia hạn) -> 200 again; Archive (revoked) -> 404; Expiry + Cron purge -> 404 & blobs deleted!
    await env.DB.prepare("UPDATE weddings SET expires_at = '2020-01-01T00:00:00Z' WHERE id = ?")
      .bind(wedA)
      .run();

    const serveExpired = await exports.default.fetch(uploaded.media.url);
    expect(serveExpired.status).toBe(404);
    expect(serveExpired.headers.get("Cache-Control")).toContain("no-store");

    // Simulate extend (gia hạn) -> active again -> 200!
    await env.DB.prepare("UPDATE weddings SET expires_at = '2029-01-01T00:00:00Z' WHERE id = ?")
      .bind(wedA)
      .run();
    expect((await exports.default.fetch(uploaded.media.url)).status).toBe(200);

    // Archive (revoked) -> 404!
    await env.DB.prepare("UPDATE weddings SET status = 'archived' WHERE id = ?")
      .bind(wedA)
      .run();
    expect((await exports.default.fetch(uploaded.media.url)).status).toBe(404);

    // Expire & run Cron cleanup -> wipes wedding_media_blobs!
    await env.DB.prepare("UPDATE weddings SET status = 'published', expires_at = '2020-01-01T00:00:00Z' WHERE id = ?")
      .bind(wedA)
      .run();
    await runLifecycleCleanup(env.DB, { weddingId: wedA });
    const blobCountRow = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM wedding_media_blobs WHERE wedding_id = ?",
    )
      .bind(wedA)
      .first<{ cnt: number }>();
    expect(blobCountRow?.cnt).toBe(0);
  });
});
