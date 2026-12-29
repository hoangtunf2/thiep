import { describe, expect, it, vi } from "vitest";
import { ApiError, adminApi, sessionStore, setApiBaseUrl } from "../src/api";
import { aggregateDashboardMetrics, buildCsvPreviewBindingKey } from "../src/app-helpers";
import {
  buildGoogleMapsUrl,
  esc,
  formatApiErrorVi,
  isExampleTemplateUrl,
  isWeddingLockedForEdit,
  slugify,
} from "../src/format";
import type { WeddingListItem } from "../src/types";

function makeWeddingItem(idx: number, lifecycleState: WeddingListItem["lifecycleState"] = "active"): WeddingListItem {
  return {
    id: `wed_${idx}`,
    studioId: "studio-1",
    slug: `slug-${idx}`,
    title: `Thiệp ${idx}`,
    brideName: `Cô Dâu ${idx}`,
    groomName: `Chú Rể ${idx}`,
    status: "published",
    timezone: "Asia/Ho_Chi_Minh",
    templateId: "ivory",
    templateVersion: "1",
    publishedRevisionId: `rev_${idx}`,
    memberRole: "owner",
    firstPublishedAt: "2026-12-29T00:00:00Z",
    expiresAt: "2027-01-13T00:00:00Z",
    expiryVersion: 1,
    purgedAt: null,
    remainingSeconds: 86400,
    lifecycleState,
    createdAt: "2026-12-29T00:00:00Z",
    updatedAt: "2026-12-29T00:00:00Z",
  };
}

describe("Wedding Admin V1 — Round 1 Review Regressions (P0 & P1)", () => {
  it("P0-3: stale 401 from old session does NOT wipe a newly logged-in session", async () => {
    const onUnauth = vi.fn();
    sessionStore.setUnauthorizedHandler(onUnauth);
    setApiBaseUrl("https://wedding-core-preview.wedding-core.workers.dev");

    // Session 1 starts a slow request
    sessionStore.setSession("session-1-token", "2027-01-01T00:00:00Z");
    let resolveSlow401!: (r: Response) => void;
    const slowPromise = new Promise<Response>((r) => {
      resolveSlow401 = r;
    });
    const fetchMock = vi.spyOn(globalThis, "fetch").mockReturnValueOnce(slowPromise);

    const inFlightReq = adminApi.listWeddings();

    // Before Session 1's 401 returns, user logs into Session 2!
    sessionStore.setSession("session-2-token", "2027-01-02T00:00:00Z");

    // Now Session 1's stale 401 arrives
    resolveSlow401(
      new Response(JSON.stringify({ error: "UNAUTHORIZED", message: "Old session expired" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(inFlightReq).rejects.toMatchObject({ status: 401 });
    // Session 2 MUST still be intact and unauthorized handler MUST NOT have fired!
    expect(sessionStore.getToken()).toBe("session-2-token");
    expect(onUnauth).not.toHaveBeenCalled();

    fetchMock.mockRestore();
    sessionStore.clear();
  });

  it("P0-3: logout clears in-memory session immediately even when remote /logout fails with network error", async () => {
    sessionStore.setSession("active-token", "2027-01-01T00:00:00Z");
    const genBefore = sessionStore.getGeneration();
    const fetchMock = vi.spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("Offline"));

    const res = await adminApi.logout();
    expect(res.remoteRevoked).toBe(false);
    expect(sessionStore.getToken()).toBeNull();
    expect(sessionStore.getGeneration()).toBeGreaterThan(genBefore);

    fetchMock.mockRestore();
  });

  it("P0-2: CSV preview binding key invalidates when weddingId, CSV content, or strategy changes", () => {
    const kA = buildCsvPreviewBindingKey("wed_A", "display_name\nKhách 1", "create_separate");
    const kB = buildCsvPreviewBindingKey("wed_B", "display_name\nKhách 1", "create_separate");
    const kStrat = buildCsvPreviewBindingKey("wed_A", "display_name\nKhách 1", "overwrite_existing");
    const kEdit = buildCsvPreviewBindingKey("wed_A", "display_name\nKhách 2", "create_separate");

    expect(kA).not.toBe(kB);
    expect(kA).not.toBe(kStrat);
    expect(kA).not.toBe(kEdit);
  });

  it("P1: KPI aggregation counts ALL 16 active weddings (no 15-wedding cap) and reports error instead of silent 0 on API failure", async () => {
    const weddings16 = Array.from({ length: 16 }, (_, i) => makeWeddingItem(i + 1));

    // Success across all 16 weddings
    const okMetrics = await aggregateDashboardMetrics(
      weddings16,
      async () => ({ guests: 3, rsvps: 2 }),
      () => false,
    );
    expect(okMetrics).toEqual({
      status: "ready",
      totalGuests: 48,
      totalRsvps: 32,
      countedWeddings: 16,
      eligibleWeddings: 16,
      failedWeddings: 0,
    });

    // If wedding #16 fails, MUST report status="error" & null totals (never silent 0!)
    const errMetrics = await aggregateDashboardMetrics(
      weddings16,
      async (id) => {
        if (id === "wed_16") throw new ApiError(500, "ERR", "Simulated failure");
        return { guests: 3, rsvps: 2 };
      },
      () => false,
    );
    expect(errMetrics?.status).toBe("error");
    expect(errMetrics?.totalGuests).toBeNull();
    expect(errMetrics?.totalRsvps).toBeNull();
    expect(errMetrics?.failedWeddings).toBe(1);
  });

  it("P1: bulk share paginates 55+ guests across pages and chunks /deliveries/preview into 50+5 batches", async () => {
    sessionStore.setSession("bulk-token", "2027-01-01T00:00:00Z");
    setApiBaseUrl("https://wedding-core-preview.wedding-core.workers.dev");

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (url, init) => {
      const u = String(url);
      if (u.includes("/guests?page=1&limit=100")) {
        return new Response(
          JSON.stringify({
            page: 1,
            limit: 50,
            total: 55,
            guests: Array.from({ length: 50 }, (_, i) => ({
              id: `g_${i + 1}`,
              displayName: `Khách ${i + 1}`,
              salutation: "Thân mời",
              partySizeLimit: 2,
              contactPhone: null,
              facebookUrl: null,
              notes: null,
              activeInviteId: `inv_${i + 1}`,
              lastOpenedAt: null,
              createdAt: "2026-12-29T00:00:00Z",
            })),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (u.includes("/guests?page=2&limit=100")) {
        return new Response(
          JSON.stringify({
            page: 2,
            limit: 50,
            total: 55,
            guests: Array.from({ length: 5 }, (_, i) => ({
              id: `g_${i + 51}`,
              displayName: `Khách ${i + 51}`,
              salutation: "Thân mời",
              partySizeLimit: 2,
              contactPhone: null,
              facebookUrl: null,
              notes: null,
              activeInviteId: `inv_${i + 51}`,
              lastOpenedAt: null,
              createdAt: "2026-12-29T00:00:00Z",
            })),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      if (u.includes("/deliveries/preview")) {
        const body = JSON.parse(String(init?.body)) as { inviteIds: string[] };
        expect(body.inviteIds.length).toBeLessThanOrEqual(50);
        return new Response(
          JSON.stringify({
            weddingId: "wed_1",
            realDeliveryEnabled: false,
            previews: body.inviteIds.map((id) => ({
              inviteId: id,
              displayName: id,
              salutation: "Thân mời",
              channel: "share_manual",
              inviteUrl: `https://wedding-templates.example.workers.dev/i/${id}`,
              messageText: `Mời ${id}`,
              realExternalSend: false,
            })),
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      throw new Error(`Unexpected URL: ${u}`);
    });

    const { inviteIds, totalGuests } = await adminApi.listAllActiveInviteIds("wed_1");
    expect(totalGuests).toBe(55);
    expect(inviteIds.length).toBe(55);

    const previewRes = await adminApi.previewDeliveries("wed_1", inviteIds);
    expect(previewRes.previews.length).toBe(55);

    fetchMock.mockRestore();
    sessionStore.clear();
  });

  it("P1: builds safe Google Maps URLs (no embed/key, rejects javascript: URLs) and formats errors/XSS safely", () => {
    expect(buildGoogleMapsUrl("https://maps.google.com/?q=10,106", "Nhà Hàng A", "Q1")).toBe(
      "https://maps.google.com/?q=10,106",
    );
    expect(buildGoogleMapsUrl("javascript:alert(1)", "Nhà Hàng Mẫu", "Số 1 Đường Mẫu")).toContain(
      "https://www.google.com/maps/search/?api=1&query=",
    );
    expect(esc(`<script>alert("x")</script>`)).toBe("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(slugify("Lễ Thành Hôn Minh Anh & Hoàng Nam")).toBe("le-thanh-hon-minh-anh-hoang-nam");
    expect(isExampleTemplateUrl("https://wedding-templates.example.workers.dev/i/abc")).toBe(true);
    expect(isWeddingLockedForEdit("expired_pending_cleanup")).toBe(true);
    expect(isWeddingLockedForEdit("purged")).toBe(true);
    expect(formatApiErrorVi(new ApiError(403, "FORBIDDEN", "err"))).toContain("403");
    expect(formatApiErrorVi(new ApiError(409, "EXPIRY_VERSION_CONFLICT", "err"))).toContain("409");
    expect(formatApiErrorVi(new ApiError(410, "WEDDING_PURGED", "err"))).toContain("[PURGED]");
  });
});
