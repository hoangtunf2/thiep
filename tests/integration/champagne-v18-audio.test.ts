import { describe, expect, it } from "vitest";
import { env, exports } from "cloudflare:workers";
import { runLifecycleCleanup } from "../../src/security/rate-limit";

const BASE = "http://127.0.0.1:8787";
const BOOTSTRAP_KEY = "test-bootstrap-key-0123456789";

// Minimal MP3 with valid ID3v2 header magic bytes
const TINY_MP3_BYTES = new Uint8Array([
  0x49, 0x44, 0x33, 0x03, 0x00, 0x00, 0x00, 0x00, 0x00, 0x0a,
  0xff, 0xfb, 0x90, 0x64, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
]);

async function bootstrapAndLogin(email: string, password: string) {
  const bRes = await exports.default.fetch(`${BASE}/api/v1/admin/auth/bootstrap`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Bootstrap-Key": BOOTSTRAP_KEY,
    },
    body: JSON.stringify({ email, displayName: "V18 Studio", password, role: "studio_admin" }),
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

describe("Champagne Paper V18 — Template Pinning, Slot Overrides & Per-Wedding Optional Audio Isolation", () => {
  it("enforces V18 schema, isolates per-wedding audio, blocks draft/foreign/expired audio, and excludes audio from images[]", async () => {
    const admin = await bootstrapAndLogin("v18-studio@example.invalid", "StrongPass123!");
    const authHeaders = {
      Authorization: `Bearer ${admin.token}`,
      "Content-Type": "application/json",
    };

    const createA = await exports.default.fetch(`${BASE}/api/v1/admin/weddings`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        slug: "cp18-wed-a",
        title: "Champagne V18 A",
        brideName: "Thảo Nguyên",
        groomName: "Quốc Bảo",
        templateId: "champagne-paper",
        templateVersion: "18.0",
      }),
    });
    expect(createA.status).toBe(201);
    const wedA = ((await createA.json()) as { wedding: { id: string } }).wedding.id;

    const createB = await exports.default.fetch(`${BASE}/api/v1/admin/weddings`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        slug: "cp18-wed-b",
        title: "Champagne V18 B",
        brideName: "Ngọc Anh",
        groomName: "Tuấn Kiệt",
        templateId: "champagne-paper",
        templateVersion: "18.0",
      }),
    });
    expect(createB.status).toBe(201);
    const wedB = ((await createB.json()) as { wedding: { id: string } }).wedding.id;

    // Reject spoofed non-audio file on /audio/upload (400)
    const badAudioForm = new FormData();
    badAudioForm.append("file", new File(["<script>alert(1)</script>"], "evil.mp3", { type: "audio/mpeg" }));
    const badAudioRes = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}/audio/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${admin.token}` },
      body: badAudioForm,
    });
    expect(badAudioRes.status).toBe(400);

    // Upload valid MP3 to Wedding A
    const audioForm = new FormData();
    audioForm.append("file", new File([TINY_MP3_BYTES], "clip-20s.mp3", { type: "audio/mpeg" }));
    const audioRes = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}/audio/upload`, {
      method: "POST",
      headers: { Authorization: `Bearer ${admin.token}` },
      body: audioForm,
    });
    expect(audioRes.status).toBe(201);
    const uploadedAudio = (await audioRes.json()) as {
      media: { id: string; url: string };
      contentType: string;
    };
    expect(uploadedAudio.contentType).toBe("audio/mpeg");

    // Draft audio BEFORE publish MUST return 404 (no-store) on public endpoint!
    const draftAudioPub = await exports.default.fetch(uploadedAudio.media.url);
    expect(draftAudioPub.status).toBe(404);
    expect(draftAudioPub.headers.get("Cache-Control")).toContain("no-store");

    // Cross-wedding audio reference on Wedding B MUST be rejected (400)!
    const crossAudioPatch = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedB}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        theme: {
          optionalMusic: {
            enabled: true,
            mediaId: uploadedAudio.media.id,
            url: uploadedAudio.media.url,
          },
        },
      }),
    });
    expect(crossAudioPatch.status).toBe(400);

    // Add event + guest + V18 visualOverrides + authorized optionalMusic on Wedding A
    await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}/events`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        slug: "tiec-v18",
        side: "both",
        title: "Tiệc Cưới Champagne",
        localDatetime: "2027-10-15T18:00",
        timezone: "Asia/Ho_Chi_Minh",
        venue: "Sảnh Kem Thanh Lịch",
        address: "Hải Phòng",
        sortOrder: 1,
      }),
    });

    const impA = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}/import/commit`, {
      method: "POST",
      headers: authHeaders,
      body: JSON.stringify({
        csv: "display_name,salutation,party_size_limit,event_slugs\nBạn Minh Châu,Trân trọng kính mời,2,tiec-v18",
        idempotencyKey: "v18-imp-a",
        duplicateStrategy: "create_separate",
      }),
    });
    expect(impA.status).toBe(201);
    const tokenA = (
      (await impA.json()) as { invites: Array<{ inviteUrl: string }> }
    ).invites[0]!.inviteUrl.split("/i/")[1]!;

    const patchA = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}`, {
      method: "PATCH",
      headers: authHeaders,
      body: JSON.stringify({
        theme: {
          visualOverrides: {
            schemaVersion: 1,
            templateId: "champagne-paper",
            templateVersion: "18.0",
            textSlots: {
              "hero.copy": { customText: "Từ hôm nay,\nmình về chung nhà.", fontFamily: "script" },
            },
            imageSlots: {},
          },
          optionalMusic: {
            enabled: true,
            mediaId: uploadedAudio.media.id,
            durationSeconds: 20,
          },
        },
      }),
    });
    expect(patchA.status).toBe(200);

    // Publish Wedding A -> public resolve contains V18 template, optionalMusic, and 0 audio items in images[]!
    const pubA = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}/publish`, {
      method: "POST",
      headers: authHeaders,
    });
    expect(pubA.status).toBe(200);

    const resolved = (await (
      await exports.default.fetch(`${BASE}/api/v1/public/invitation/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: tokenA }),
      })
    ).json()) as {
      wedding: {
        template: { id: string; version: string };
        images: Array<{ url: string }>;
        theme: { optionalMusic: { enabled: boolean; url?: string; durationSeconds?: number } };
      };
    };
    expect(resolved.wedding.template).toEqual({ id: "champagne-paper", version: "18.0" });
    expect(resolved.wedding.images).toEqual([]); // Audio MUST NOT leak into images[]!
    expect(resolved.wedding.theme.optionalMusic.enabled).toBe(true);
    expect(resolved.wedding.theme.optionalMusic.url).toBe(uploadedAudio.media.url);

    // Published audio now serves 200 with audio/mpeg + no-store + nosniff
    const pubAudioRes = await exports.default.fetch(uploadedAudio.media.url);
    expect(pubAudioRes.status).toBe(200);
    expect(pubAudioRes.headers.get("Content-Type")).toBe("audio/mpeg");
    expect(pubAudioRes.headers.get("Cache-Control")).toBe("no-store");
    expect(pubAudioRes.headers.get("X-Content-Type-Options")).toBe("nosniff");

    // Expiry -> 404 & Cron purge deletes audio blob!
    await env.DB.prepare("UPDATE weddings SET expires_at = '2020-01-01T00:00:00Z' WHERE id = ?")
      .bind(wedA)
      .run();
    expect((await exports.default.fetch(uploadedAudio.media.url)).status).toBe(404);
    await runLifecycleCleanup(env.DB, { weddingId: wedA });
    const blobCnt = await env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM wedding_media_blobs WHERE wedding_id = ?",
    )
      .bind(wedA)
      .first<{ cnt: number }>();
    expect(blobCnt?.cnt).toBe(0);
  });
});
