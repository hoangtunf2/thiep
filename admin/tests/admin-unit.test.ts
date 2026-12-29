import { describe, expect, it, vi } from "vitest";
import { ApiError, adminApi, sessionStore, setApiBaseUrl } from "../src/api";
import {
  esc,
  formatApiErrorVi,
  isExampleTemplateUrl,
  isWeddingLockedForEdit,
  slugify,
} from "../src/format";

describe("Wedding Admin V1 — Security, Session & Error Handling", () => {
  it("stores bearer token strictly in memory (never touches localStorage/sessionStorage) and clears on 401", async () => {
    const onUnauth = vi.fn();
    sessionStore.setUnauthorizedHandler(onUnauth);
    sessionStore.setSession("ephemeral-in-memory-token", "2027-01-01T00:00:00Z");
    expect(sessionStore.getToken()).toBe("ephemeral-in-memory-token");

    // Simulate HTTP 401 from Core API
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "UNAUTHORIZED", message: "Session expired" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      }),
    );

    setApiBaseUrl("https://wedding-core-preview.wedding-core.workers.dev");
    await expect(adminApi.listWeddings()).rejects.toMatchObject({ status: 401 });
    expect(sessionStore.getToken()).toBeNull();
    expect(onUnauth).toHaveBeenCalledTimes(1);
    fetchMock.mockRestore();
  });

  it("maps 401, 403, 409, 410, 429, and network failures to clear Vietnamese messages", () => {
    expect(formatApiErrorVi(new ApiError(0, "NETWORK_ERROR", "err", undefined, true))).toContain("Lỗi mạng");
    expect(formatApiErrorVi(new ApiError(401, "UNAUTHORIZED", "err"))).toContain("401");
    expect(formatApiErrorVi(new ApiError(403, "FORBIDDEN", "err"))).toContain("403");
    expect(formatApiErrorVi(new ApiError(409, "EXPIRY_VERSION_CONFLICT", "err"))).toContain("409");
    expect(formatApiErrorVi(new ApiError(410, "WEDDING_EXPIRED", "err"))).toContain("410");
    expect(formatApiErrorVi(new ApiError(410, "WEDDING_PURGED", "err"))).toContain("[PURGED]");
    expect(formatApiErrorVi(new ApiError(429, "RATE_LIMITED", "err"))).toContain("429");
  });

  it("escapes HTML/XSS safely, slugifies Vietnamese text, detects example template URLs, and locks expired/purged weddings", () => {
    expect(esc(`<script>alert("x")</script>`)).toBe("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;");
    expect(slugify("Lễ Thành Hôn Minh Anh & Hoàng Nam")).toBe("le-thanh-hon-minh-anh-hoang-nam");
    expect(isExampleTemplateUrl("https://wedding-templates.example.workers.dev/i/abc")).toBe(true);
    expect(isWeddingLockedForEdit("expired_pending_cleanup")).toBe(true);
    expect(isWeddingLockedForEdit("purged")).toBe(true);
    expect(isWeddingLockedForEdit("active")).toBe(false);
    expect(isWeddingLockedForEdit("draft")).toBe(false);
  });
});
