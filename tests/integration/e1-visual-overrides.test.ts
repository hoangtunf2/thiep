import { describe, expect, it } from "vitest";
import { exports } from "cloudflare:workers";

const BASE = "http://127.0.0.1:8787";
const BOOTSTRAP_KEY = "test-bootstrap-key-0123456789";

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

describe("E1 Visual Editor — Server Schema Validation, Tenant Isolation & Immutable Snapshots", () => {
  it("isolates visualOverrides between Wedding A and Wedding B, keeps published snapshot immutable on draft edit, and rejects invalid overrides (400)", async () => {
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
            imageSlots: { venue: { url: "https://cdn.example.invalid/v.webp" } },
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

    // Save valid visualOverrides on Wedding A (XSS in customText sanitized on publish)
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
              hero: { url: "https://cdn.example.invalid/a-hero.webp", alt: "Ảnh A", posX: 40, posY: 30, zoom: 1.2 },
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

    // Publish Wedding A -> public DTO contains sanitized visualOverrides
    const pub1 = await exports.default.fetch(`${BASE}/api/v1/admin/weddings/${wedA}/publish`, {
      method: "POST",
      headers: authHeaders,
    });
    expect(pub1.status).toBe(200);

    const resolve1 = (await (
      await exports.default.fetch(`${BASE}/api/v1/public/invitation/resolve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: tokenA }),
      })
    ).json()) as {
      wedding: {
        template: { id: string; version: string };
        theme: { visualOverrides: { textSlots: Record<string, { color?: string; customText?: string }> } };
      };
    };
    expect(resolve1.wedding.template).toEqual({ id: "noir-editorial", version: "14.0" });
    expect(resolve1.wedding.theme.visualOverrides.textSlots["hero.groom"]?.color).toBe("#9F1239");
    expect(resolve1.wedding.theme.visualOverrides.textSlots["names.headline"]?.customText).toBe(
      "HÂN HẠNH ĐÓN TIẾP",
    );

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
  });
});
