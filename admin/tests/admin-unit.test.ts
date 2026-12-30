import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { ApiError, adminApi, sessionStore, setApiBaseUrl } from "../src/api";
import {
  aggregateDashboardMetrics,
  buildCsvPreviewBindingKey,
  computeResponseMetrics,
  executeCsvCommitGuarded,
  executePublishWeddingGuarded,
  readCsvFileGuarded,
  shouldShowRsvpPagination,
} from "../src/app-helpers";
import {
  buildGoogleMapsUrl,
  esc,
  formatApiErrorVi,
  formatRoleVi,
  formatVnDateShort,
  isExampleTemplateUrl,
  isValidGoogleMapsUrl,
  isWeddingLockedForEdit,
  isoToVnDatetimeLocal,
  slugify,
  vnDatetimeLocalToIso,
} from "../src/format";
import {
  CHAMPAGNE_V18_EDITABLE_SCHEMA,
  EditorUndoStack,
  WB05_V14_EDITABLE_SCHEMA,
  computeCoverScaleForRotation,
  createEmptyVisualOverrides,
  getEditableSchemaForTemplate,
  mapRotatedDragDelta,
  resolveEffectiveImageSlots,
} from "../src/editor-schema";
import {
  applyExifOrientationTransform,
  computeOrientedDimensions,
  fitDimensionsKeepingAspect,
  readImageExifOrientation,
  readJpegExifOrientation,
  readPngExifOrientation,
  readWebpExifOrientation,
} from "../src/image-compress";
import { MediaBlobHydrator } from "../src/media-hydrator";
import {
  DEFAULT_TEMPLATE_ID,
  DEFAULT_TEMPLATE_VERSION,
  REGISTERED_TEMPLATES,
  TEMPLATES_PREVIEW_ORIGIN,
  hasGuestRendererForTemplate,
  resolvePublishedTemplateSnapshot,
  resolveRegisteredTemplateInput,
  validateTemplateLinkAction,
} from "../src/template-registry";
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

  it("P1: builds safe Google Maps DIRECTIONS URLs (validates Google Maps hostnames, rejects arbitrary https/javascript, no embed/key)", () => {
    expect(isValidGoogleMapsUrl("https://maps.google.com/?q=10,106")).toBe(true);
    expect(isValidGoogleMapsUrl("https://www.google.com/maps/dir/?api=1&destination=Hanoi")).toBe(true);
    expect(isValidGoogleMapsUrl("https://maps.app.goo.gl/abc123")).toBe(true);
    expect(isValidGoogleMapsUrl("https://evil.example/phish")).toBe(false);
    expect(isValidGoogleMapsUrl("https://www.google.com/search?q=not-maps")).toBe(false);

    expect(buildGoogleMapsUrl("https://maps.google.com/?q=10,106", "Nhà Hàng A", "Q1")).toBe(
      "https://maps.google.com/?q=10,106",
    );
    // Arbitrary non-Maps https URL MUST be rejected and fall back to standard directions URL
    const evilFallback = buildGoogleMapsUrl("https://evil.example/redirect", "Nhà Hàng Mẫu", "Số 1 Đường Mẫu");
    expect(evilFallback).toBe(
      `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent("Nhà Hàng Mẫu, Số 1 Đường Mẫu")}`,
    );
    expect(buildGoogleMapsUrl("javascript:alert(1)", "Nhà Hàng Mẫu", "Số 1 Đường Mẫu")).toContain(
      "https://www.google.com/maps/dir/?api=1&destination=",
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

  it("R2 P0-1: deferred file.text() followed by wedding switch (A -> B) or logout/relogin discards CSV without mutating B", async () => {
    let activeWedding = "wed_A";
    const startGen = sessionStore.setSession("sess-a", "2027-01-01T00:00:00Z");

    let resolveFile!: (txt: string) => void;
    const deferredFileText = () =>
      new Promise<string>((r) => {
        resolveFile = r;
      });

    const hashSpy = vi.fn(async () => "deadbeef1234");
    const task = readCsvFileGuarded(
      deferredFileText,
      hashSpy,
      "wed_A",
      () => activeWedding === "wed_A" && sessionStore.getGeneration() === startGen,
    );

    // User switches from Wedding A to Wedding B while file.text() is still pending
    activeWedding = "wed_B";
    resolveFile("display_name\nKhách Riêng A");

    const res = await task;
    expect(res).toBeNull();
    expect(hashSpy).not.toHaveBeenCalled();

    // Also test logout/relogin (even same role!) during file.text()
    activeWedding = "wed_A";
    const gen1 = sessionStore.setSession("sess-1", "2027-01-01T00:00:00Z");
    const task2 = readCsvFileGuarded(
      deferredFileText,
      hashSpy,
      "wed_A",
      () => activeWedding === "wed_A" && sessionStore.getGeneration() === gen1,
    );
    sessionStore.clear();
    sessionStore.setSession("sess-2-same-role", "2027-01-02T00:00:00Z");
    resolveFile("display_name\nKhách Phiên Cũ");
    expect(await task2).toBeNull();
    sessionStore.clear();
  });

  it("R2 P0-2: deferred hash + logout/relogin before commitCsv NEVER sends API request under Session #2 token", async () => {
    setApiBaseUrl("https://wedding-core-preview.wedding-core.workers.dev");
    const gen1 = sessionStore.setSession("session-1-tok", "2027-01-01T00:00:00Z");
    const fetchMock = vi.spyOn(globalThis, "fetch");

    let resolveHash!: (h: string) => void;
    const deferredHash = () =>
      new Promise<string>((r) => {
        resolveHash = r;
      });

    const commitSpy = vi.fn(async (idemKey: string) =>
      adminApi.commitCsv(
        "wed_A",
        { csv: "display_name\nKhách 1", idempotencyKey: idemKey, duplicateStrategy: "create_separate" },
        { expectedSessionGen: gen1 },
      ),
    );

    const task = executeCsvCommitGuarded(
      {
        weddingId: "wed_A",
        csvSnapshot: "display_name\nKhách 1",
        existingIdempotencyKey: "",
        strategy: "create_separate",
      },
      deferredHash,
      commitSpy,
      () => sessionStore.getGeneration() === gen1,
    );

    // User logs out and logs in as Session #2 (same role) while sha256ShortHex is pending
    sessionStore.clear();
    sessionStore.setSession("session-2-tok", "2027-01-02T00:00:00Z");
    resolveHash("aabbccddeeff");

    expect(await task).toBeNull();
    expect(commitSpy).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();

    // Direct call with stale expectedSessionGen also rejects ABORTED with 0 fetch calls
    await expect(
      adminApi.commitCsv(
        "wed_A",
        { csv: "display_name\nKhách 1", idempotencyKey: "k1", duplicateStrategy: "create_separate" },
        { expectedSessionGen: gen1 },
      ),
    ).rejects.toMatchObject({ isAborted: true });
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockRestore();
    sessionStore.clear();
  });

  it("R2 P0-2: multi-chunk previewDeliveries stops immediately before chunk 2 if session or wedding changes", async () => {
    setApiBaseUrl("https://wedding-core-preview.wedding-core.workers.dev");
    const gen1 = sessionStore.setSession("session-1-share", "2027-01-01T00:00:00Z");
    const inviteIds120 = Array.from({ length: 120 }, (_, i) => `inv_${i + 1}`);
    let chunkCalls = 0;

    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      chunkCalls += 1;
      const auth = (init?.headers as Record<string, string>)?.Authorization;
      expect(auth).toBe("Bearer session-1-share");
      // Simulate user logging out and logging into Session #2 right after chunk 1 completes!
      sessionStore.clear();
      sessionStore.setSession("session-2-share", "2027-01-02T00:00:00Z");
      return new Response(
        JSON.stringify({ weddingId: "wed_A", realDeliveryEnabled: false, previews: [] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    await expect(
      adminApi.previewDeliveries("wed_A", inviteIds120, undefined, { expectedSessionGen: gen1 }),
    ).rejects.toMatchObject({ isAborted: true });

    // Chunk 2 and Chunk 3 MUST NEVER have been called!
    expect(chunkCalls).toBe(1);

    fetchMock.mockRestore();
    sessionStore.clear();
  });

  it("R3 P1: csvOpGen prevents out-of-order 2-file read on same wedding AND A -> B -> A revisit from overwriting newer CSV", async () => {
    let csvOpGen = 0;
    let activeWedding = "wed_A";
    const sessionGen = sessionStore.setSession("op-gen-tok", "2027-01-01T00:00:00Z");

    let resolveFile1!: (s: string) => void;
    let resolveFile2!: (s: string) => void;
    const f1 = () => new Promise<string>((r) => { resolveFile1 = r; });
    const f2 = () => new Promise<string>((r) => { resolveFile2 = r; });
    const hashFn = async (s: string) => `h_${s.length}`;

    // Select File 1 (slow) on Wedding A
    const op1 = ++csvOpGen;
    const task1 = readCsvFileGuarded(
      f1,
      hashFn,
      "wed_A",
      () => op1 === csvOpGen && activeWedding === "wed_A" && sessionStore.getGeneration() === sessionGen,
    );

    // Select File 2 (fast) on SAME Wedding A before File 1 finishes
    const op2 = ++csvOpGen;
    const task2 = readCsvFileGuarded(
      f2,
      hashFn,
      "wed_A",
      () => op2 === csvOpGen && activeWedding === "wed_A" && sessionStore.getGeneration() === sessionGen,
    );

    resolveFile2("display_name\nFile Mới #2");
    const res2 = await task2;
    expect(res2?.csvText).toBe("display_name\nFile Mới #2");

    // Slow File 1 finishes AFTER File 2 -> MUST be discarded (returns null)
    resolveFile1("display_name\nFile Cũ #1");
    expect(await task1).toBeNull();

    // Also test A -> B -> A revisit: switching away increments csvOpGen, so returning to A still rejects stale file from first visit!
    let resolveVisit1!: (s: string) => void;
    const opVisit1 = ++csvOpGen;
    const taskVisit1 = readCsvFileGuarded(
      () => new Promise<string>((r) => { resolveVisit1 = r; }),
      hashFn,
      "wed_A",
      () => opVisit1 === csvOpGen && activeWedding === "wed_A" && sessionStore.getGeneration() === sessionGen,
    );
    activeWedding = "wed_B";
    csvOpGen += 1; // resetWeddingScopedState()
    activeWedding = "wed_A";
    csvOpGen += 1; // resetWeddingScopedState()
    resolveVisit1("display_name\nStale Visit 1");
    expect(await taskVisit1).toBeNull();

    sessionStore.clear();
  });

  it("UX Polish: converts UTC ISO <-> Vietnam datetime-local (+07:00) and formats Vietnamese role labels", () => {
    expect(isoToVnDatetimeLocal("2027-01-15T11:30:00Z")).toBe("2027-01-15T18:30");
    expect(isoToVnDatetimeLocal("2027-01-15T17:00:00Z")).toBe("2027-01-16T00:00");
    expect(isoToVnDatetimeLocal(null)).toBe("");
    expect(isoToVnDatetimeLocal("invalid-date")).toBe("");

    expect(vnDatetimeLocalToIso("2027-01-15T18:30")).toBe("2027-01-15T18:30:00+07:00");
    expect(vnDatetimeLocalToIso("2027-01-15T18:30:45")).toBe("2027-01-15T18:30:45+07:00");
    expect(vnDatetimeLocalToIso("")).toBe("");

    // Roundtrip check
    const iso = vnDatetimeLocalToIso("2027-02-20T09:15");
    expect(isoToVnDatetimeLocal(iso)).toBe("2027-02-20T09:15");

    expect(formatVnDateShort("2027-01-15T11:30:00Z")).toContain("2027");
    expect(formatVnDateShort(null)).toBe("Chưa đặt");

    expect(formatRoleVi("studio_admin")).toBe("Quản trị viên");
    expect(formatRoleVi("studio_editor")).toBe("Biên tập viên");
    expect(formatRoleVi("couple_viewer")).toBe("Chỉ xem");
  });

  it("UI Polish P0: logout/relogin during save NEVER calls publishWedding(A) under Session #2", async () => {
    setApiBaseUrl("https://wedding-core-preview.wedding-core.workers.dev");
    const gen1 = sessionStore.setSession("sess-1-pub", "2027-01-01T00:00:00Z");
    const fetchMock = vi.spyOn(globalThis, "fetch");
    let activeWedding = "wed_A";
    const draftVersion = 1;

    let resolveSave!: () => void;
    const saveDraft = vi.fn(
      () =>
        new Promise<{ ok: boolean; savedDraftVersion: number; hasNewerEdits: boolean }>((r) => {
          resolveSave = () => r({ ok: true, savedDraftVersion: draftVersion, hasNewerEdits: false });
        }),
    );
    const publishSpy = vi.fn(async (wid: string, expectedSessionGen: number) =>
      adminApi.publishWedding(wid, { expectedSessionGen }),
    );

    const task = executePublishWeddingGuarded(
      { weddingId: "wed_A", startSessionGen: gen1, hasUnsavedChanges: true },
      {
        isContextStillValid: () =>
          sessionStore.getGeneration() === gen1 && activeWedding === "wed_A",
        getDraftVersion: () => draftVersion,
        saveDraft,
        publishFn: publishSpy,
      },
    );

    // While saving A, user logs out and logs into Session #2 and opens B!
    sessionStore.clear();
    sessionStore.setSession("sess-2-pub", "2027-01-02T00:00:00Z");
    activeWedding = "wed_B";
    resolveSave();

    const outcome = await task;
    expect(outcome.status).toBe("aborted_context");
    expect(publishSpy).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();

    // Direct API guard also blocks stale expectedSessionGen with 0 fetch calls
    await expect(
      adminApi.publishWedding("wed_A", { expectedSessionGen: gen1 }),
    ).rejects.toMatchObject({ isAborted: true });
    await expect(
      adminApi.patchWedding("wed_A", { title: "Stale" }, { expectedSessionGen: gen1 }),
    ).rejects.toMatchObject({ isAborted: true });
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockRestore();
    sessionStore.clear();
  });

  it("UI Polish P0: switching wedding A->B, save failure, or newer user edits during save blocks publishWedding", async () => {
    const gen1 = sessionStore.setSession("sess-p0-cases", "2027-01-01T00:00:00Z");

    // Case 1: Wedding switches A -> B while saving
    let activeWedding = "wed_A";
    let resolveSave1!: () => void;
    const pub1 = vi.fn();
    const t1 = executePublishWeddingGuarded(
      { weddingId: "wed_A", startSessionGen: gen1, hasUnsavedChanges: true },
      {
        isContextStillValid: () =>
          sessionStore.getGeneration() === gen1 && activeWedding === "wed_A",
        getDraftVersion: () => 1,
        saveDraft: () =>
          new Promise((r) => {
            resolveSave1 = () => r({ ok: true, savedDraftVersion: 1, hasNewerEdits: false });
          }),
        publishFn: pub1,
      },
    );
    activeWedding = "wed_B";
    resolveSave1();
    expect((await t1).status).toBe("aborted_context");
    expect(pub1).not.toHaveBeenCalled();

    // Case 2: Save fails -> NEVER calls publish
    activeWedding = "wed_A";
    const pub2 = vi.fn();
    const res2 = await executePublishWeddingGuarded(
      { weddingId: "wed_A", startSessionGen: gen1, hasUnsavedChanges: true },
      {
        isContextStillValid: () =>
          sessionStore.getGeneration() === gen1 && activeWedding === "wed_A",
        getDraftVersion: () => 2,
        saveDraft: async () => ({ ok: false, savedDraftVersion: 2, hasNewerEdits: false }),
        publishFn: pub2,
      },
    );
    expect(res2.status).toBe("save_failed");
    expect(pub2).not.toHaveBeenCalled();

    // Case 3: User types newer edits while saving -> does NOT publish stale draft & preserves dirty edits
    let draftVersion = 3;
    let resolveSave3!: () => void;
    const pub3 = vi.fn();
    const t3 = executePublishWeddingGuarded(
      { weddingId: "wed_A", startSessionGen: gen1, hasUnsavedChanges: true },
      {
        isContextStillValid: () =>
          sessionStore.getGeneration() === gen1 && activeWedding === "wed_A",
        getDraftVersion: () => draftVersion,
        saveDraft: () =>
          new Promise((r) => {
            resolveSave3 = () =>
              r({ ok: true, savedDraftVersion: 3, hasNewerEdits: draftVersion !== 3 });
          }),
        publishFn: pub3,
      },
    );
    draftVersion = 4; // User typed while save was in flight!
    resolveSave3();
    expect((await t3).status).toBe("newer_edits_pending");
    expect(pub3).not.toHaveBeenCalled();

    // Case 4: Clean save with unchanged context & version -> publishes with exact startSessionGen
    const pub4 = vi.fn(async () => ({ expiresAt: "2027-01-20T00:00:00Z" }));
    const res4 = await executePublishWeddingGuarded(
      { weddingId: "wed_A", startSessionGen: gen1, hasUnsavedChanges: true },
      {
        isContextStillValid: () =>
          sessionStore.getGeneration() === gen1 && activeWedding === "wed_A",
        getDraftVersion: () => draftVersion,
        saveDraft: async () => ({ ok: true, savedDraftVersion: draftVersion, hasNewerEdits: false }),
        publishFn: pub4,
      },
    );
    expect(res4.status).toBe("published");
    expect(pub4).toHaveBeenCalledWith("wed_A", gen1);

    sessionStore.clear();
  });

  it("R2 P0/1: deferred publish ACK + user edits draft during publish preserves newer draft & never auto-publishes; error & context switch handled safely", async () => {
    const gen1 = sessionStore.setSession("sess-r2-p01", "2027-01-01T00:00:00Z");
    let activeWedding = "wed_A";
    let draftVersion = 10;
    let publishCalls = 0;

    // Case 1: Deferred publish ACK + user edits story while server is responding
    let resolvePublish!: () => void;
    const publishTask = executePublishWeddingGuarded(
      { weddingId: "wed_A", startSessionGen: gen1, hasUnsavedChanges: false },
      {
        isContextStillValid: () =>
          sessionStore.getGeneration() === gen1 && activeWedding === "wed_A",
        getDraftVersion: () => draftVersion,
        saveDraft: vi.fn(),
        publishFn: () =>
          new Promise<{ expiresAt: string }>((r) => {
            publishCalls += 1;
            resolvePublish = () => r({ expiresAt: "2027-01-25T00:00:00Z" });
          }),
      },
    );

    // User types a new story edit while publish request is in flight!
    draftVersion = 11;
    resolvePublish();

    const ackOutcome = await publishTask;
    expect(ackOutcome.status).toBe("published");
    if (ackOutcome.status === "published") {
      expect(ackOutcome.publishedDraftVersion).toBe(10);
      expect(ackOutcome.hasNewerEditsAfterPublish).toBe(true);
    }
    // MUST NOT auto-publish the newer draft!
    expect(publishCalls).toBe(1);

    // Case 2: Publish API fails -> rejects cleanly (caller keeps draft & hasUnsavedChanges)
    await expect(
      executePublishWeddingGuarded(
        { weddingId: "wed_A", startSessionGen: gen1, hasUnsavedChanges: false },
        {
          isContextStillValid: () =>
            sessionStore.getGeneration() === gen1 && activeWedding === "wed_A",
          getDraftVersion: () => draftVersion,
          saveDraft: vi.fn(),
          publishFn: async () => {
            throw new ApiError(500, "SERVER_ERR", "Publish failed");
          },
        },
      ),
    ).rejects.toMatchObject({ status: 500 });

    // Case 3: Context switch (wedding A -> B or logout) while publish is in flight -> aborted_context
    let resolvePublish3!: () => void;
    const task3 = executePublishWeddingGuarded(
      { weddingId: "wed_A", startSessionGen: gen1, hasUnsavedChanges: false },
      {
        isContextStillValid: () =>
          sessionStore.getGeneration() === gen1 && activeWedding === "wed_A",
        getDraftVersion: () => draftVersion,
        saveDraft: vi.fn(),
        publishFn: () =>
          new Promise<{ expiresAt: string }>((r) => {
            resolvePublish3 = () => r({ expiresAt: "2027-01-25T00:00:00Z" });
          }),
      },
    );
    activeWedding = "wed_B";
    resolvePublish3();
    expect((await task3).status).toBe("aborted_context");

    sessionStore.clear();
  });

  it("R2 P1: 2 events / 2 guests where 1 guest answers both reports 1 pending guest (never 0); 51+ multi-event responses never fabricate distinct count; pagination stays visible on empty filtered page", () => {
    // Scenario 1: 2 events, 2 guests total, ONLY Guest 1 answered BOTH events
    const twoEventOneGuestMetrics = computeResponseMetrics({
      totalGuests: 2,
      eventCount: 2,
      eventTitlesById: { ev_a: "Lễ Vu Quy", ev_b: "Tiệc Chính" },
      rsvpsData: {
        page: 1,
        limit: 25,
        total: 2,
        summaryByEvent: [
          { eventId: "ev_a", attendingCount: 1, declinedCount: 0, maybeCount: 0, attendingPartySize: 2 },
          { eventId: "ev_b", attendingCount: 1, declinedCount: 0, maybeCount: 0, attendingPartySize: 2 },
        ],
        rsvps: [
          {
            id: "r1",
            guestId: "g_1",
            inviteId: "i_1",
            eventId: "ev_a",
            eventTitle: "Lễ Vu Quy",
            guestDisplayName: "Khách 1",
            guestSalutation: "Thân mời",
            status: "attending",
            partySize: 2,
            note: null,
            updatedAt: "2026-12-30T00:00:00Z",
          },
          {
            id: "r2",
            guestId: "g_1",
            inviteId: "i_1",
            eventId: "ev_b",
            eventTitle: "Tiệc Chính",
            guestDisplayName: "Khách 1",
            guestSalutation: "Thân mời",
            status: "attending",
            partySize: 2,
            note: null,
            updatedAt: "2026-12-30T00:00:00Z",
          },
        ],
      },
    });
    expect(twoEventOneGuestMetrics.attendingResponses).toBe(2);
    expect(twoEventOneGuestMetrics.distinctRespondedGuests).toBe(1);
    expect(twoEventOneGuestMetrics.pendingGuests).toBe(1); // Guest 2 is STILL pending!
    expect(twoEventOneGuestMetrics.perEvent.length).toBe(2);

    // Scenario 2: 55 responses across 2 events (Page 1 has ONLY 25 "declined" rows -> "attending" tab is empty on Page 1!)
    const page1OnlyDeclined = {
      page: 1,
      limit: 25,
      total: 55,
      summaryByEvent: [
        { eventId: "ev_a", attendingCount: 18, declinedCount: 15, maybeCount: 2, attendingPartySize: 36 },
        { eventId: "ev_b", attendingCount: 10, declinedCount: 10, maybeCount: 0, attendingPartySize: 20 },
      ],
      rsvps: Array.from({ length: 25 }, (_, i) => ({
        id: `r_${i}`,
        guestId: `g_${i}`,
        inviteId: `i_${i}`,
        eventId: "ev_a",
        eventTitle: "Lễ Vu Quy",
        guestDisplayName: `Khách ${i}`,
        guestSalutation: "Thân mời",
        status: "declined" as const,
        partySize: 0,
        note: null,
        updatedAt: "2026-12-30T00:00:00Z",
      })),
    };
    const multiPageMetrics = computeResponseMetrics({
      totalGuests: 40,
      eventCount: 2,
      rsvpsData: page1OnlyDeclined,
    });
    // Exact all-page totals from summaryByEvent (NOT 0 from page 1!)
    expect(multiPageMetrics.attendingResponses).toBe(28);
    expect(multiPageMetrics.attendingPeople).toBe(56);
    expect(multiPageMetrics.declinedResponses).toBe(25);
    expect(multiPageMetrics.maybeResponses).toBe(2);
    // Multi-event + paginated -> honest null (never fabricates wrong distinct total)
    expect(multiPageMetrics.pendingGuests).toBeNull();
    expect(multiPageMetrics.pendingScopeNote).toContain("55 lượt");
    // Pagination MUST stay visible even though Page 1 has 0 "attending" rows!
    expect(shouldShowRsvpPagination(page1OnlyDeclined)).toBe(true);
  });

  it("T0 WB-05 Registry: accepts registered alias & official preview URL, rejects arbitrary URLs, and pins published V14 across alias removal & V15 registration", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    // Accepts alias & canonical preview URL
    const byAlias = resolveRegisteredTemplateInput("WB-05");
    expect(byAlias.ok).toBe(true);
    if (byAlias.ok) {
      expect(byAlias.entry.id).toBe("noir-editorial");
      expect(byAlias.entry.version).toBe("14.0");
      expect(byAlias.entry.capabilities).toEqual({ rsvp: false, wishes: false });
    }

    const byUrl = resolveRegisteredTemplateInput(
      `${TEMPLATES_PREVIEW_ORIGIN}/templates/noir-editorial/14.0/`,
    );
    expect(byUrl.ok).toBe(true);
    if (byUrl.ok) {
      expect(byUrl.matchedBy).toBe("preview_url");
      expect(byUrl.entry.id).toBe("noir-editorial");
      expect(byUrl.entry.version).toBe("14.0");
    }

    // Strictly rejects arbitrary external websites, http://, javascript:, unregistered paths (0 fetch calls!)
    expect(resolveRegisteredTemplateInput("https://evil.example/templates/noir-editorial/14.0/").ok).toBe(false);
    expect(resolveRegisteredTemplateInput("http://wedding-templates-preview.wedding-core.workers.dev/templates/noir-editorial/14.0/").ok).toBe(false);
    expect(resolveRegisteredTemplateInput("javascript:alert(1)").ok).toBe(false);
    expect(resolveRegisteredTemplateInput(`${TEMPLATES_PREVIEW_ORIGIN}/private/secret-review-path`).ok).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Deleting preview aliases does NOT break already-published noir-editorial@14.0 snapshot
    const catalogNoAliases = REGISTERED_TEMPLATES.map((t) => ({
      ...t,
      allowedAliases: [],
      canonicalPreviewUrl: "",
    }));
    const pinnedAfterAliasDelete = resolvePublishedTemplateSnapshot(
      "noir-editorial",
      "14.0",
      catalogNoAliases,
    );
    expect(pinnedAfterAliasDelete?.id).toBe("noir-editorial");
    expect(pinnedAfterAliasDelete?.version).toBe("14.0");

    // Registering a future version (15.0) does NOT alter existing published 14.0 links
    const baseWb05 = REGISTERED_TEMPLATES[0]!;
    const catalogWithV15 = [
      ...REGISTERED_TEMPLATES,
      {
        ...baseWb05,
        version: "15.0",
        name: "WB-05 · Noir Editorial (V15)",
      },
    ];
    const pinnedV14 = resolvePublishedTemplateSnapshot("noir-editorial", "14.0", catalogWithV15);
    const pinnedV15 = resolvePublishedTemplateSnapshot("noir-editorial", "15.0", catalogWithV15);
    expect(pinnedV14?.version).toBe("14.0");
    expect(pinnedV15?.version).toBe("15.0");

    fetchSpy.mockRestore();
  });

  it("T0 R1 P0: guest renderer registry dispatches strictly by (id, version), blocks ivory/1 and noir-editorial/15.0, and pins V14 after V15 is added", () => {
    const registryPath = path.resolve(process.cwd(), "../templates/public/renderer-registry.js");
    const code = fs.readFileSync(registryPath, "utf8");
    const sandbox: Record<string, unknown> = {};
    sandbox.globalThis = sandbox;
    vm.runInNewContext(code, sandbox);

    const api = sandbox.WeddingTemplateRendererRegistry as {
      DEFAULT_RENDERERS: Record<string, { id: string; version: string; guestHtmlPath: string }>;
      resolveRendererForSnapshot: (
        id: string,
        ver: string,
        reg?: Record<string, { id: string; version: string; guestHtmlPath: string }>,
      ) => { id: string; version: string; guestHtmlPath: string } | null;
    };

    // Unsupported template & unregistered version MUST return null (NEVER fall back to V14!)
    expect(api.resolveRendererForSnapshot("ivory", "1")).toBeNull();
    expect(api.resolveRendererForSnapshot("noir-editorial", "15.0")).toBeNull();
    expect(api.resolveRendererForSnapshot("", "14.0")).toBeNull();

    // Exact match returns V14 renderer
    const v14 = api.resolveRendererForSnapshot("noir-editorial", "14.0");
    expect(v14?.id).toBe("noir-editorial");
    expect(v14?.version).toBe("14.0");
    expect(v14?.guestHtmlPath).toBe("/templates/noir-editorial/14.0/guest.html");

    // Adding V15 renderer to registry MUST NOT change V14 link resolution
    const withV15 = {
      ...api.DEFAULT_RENDERERS,
      "noir-editorial@15.0": {
        id: "noir-editorial",
        version: "15.0",
        guestHtmlPath: "/templates/noir-editorial/15.0/guest.html",
      },
    };
    expect(api.resolveRendererForSnapshot("noir-editorial", "14.0", withV15)?.version).toBe("14.0");
    expect(api.resolveRendererForSnapshot("noir-editorial", "15.0", withV15)?.version).toBe("15.0");
  });

  it("T0 R1 P1: guest.html has ZERO demo couple/venue/dress photos; 0 and 1 wedding images never leak demo photos at arch/dress/venue", () => {
    const guestHtmlPath = path.resolve(
      process.cwd(),
      "../templates/public/templates/noir-editorial/14.0/guest.html",
    );
    const guestHtml = fs.readFileSync(guestHtmlPath, "utf8");

    // Demo couple/venue/dress/suit photos MUST exist ONLY in static index.html, NEVER in guest.html!
    expect(guestHtml).not.toContain("couple-main-reconstructed");
    expect(guestHtml).not.toContain("couple-arch-reconstructed");
    expect(guestHtml).not.toContain("couple-close-main");
    expect(guestHtml).not.toContain("couple-close-arch");
    expect(guestHtml).not.toContain("dress-detail-reconstructed");
    expect(guestHtml).not.toContain("suit-detail-reconstructed");
    expect(guestHtml).not.toContain("venue-reconstructed");

    const resolverPath = path.resolve(
      process.cwd(),
      "../templates/public/templates/noir-editorial/14.0/wb05-live-resolver.js",
    );
    const resolverCode = fs.readFileSync(resolverPath, "utf8");
    const sandbox: Record<string, unknown> = { URL };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(resolverCode, sandbox);

    const planFn = sandbox.planWb05WeddingImages as (
      images: Array<{ url: string; alt?: string }>,
    ) => {
      heroImage: { url: string; alt: string } | null;
      archImage: { url: string; alt: string } | null;
      albumImages: Array<{ url: string; alt: string }>;
      venueImage: null;
      dressImages: never[];
    };

    // 0 images -> neutral placeholder hero, hidden arch/album, no venue/dress guessing
    const p0 = planFn([]);
    expect(p0.heroImage).toBeNull();
    expect(p0.archImage).toBeNull();
    expect(p0.albumImages).toEqual([]);
    expect(p0.venueImage).toBeNull();
    expect(p0.dressImages).toEqual([]);

    // 1 image -> hero uses img[0], arch & album stay hidden (NEVER demo photo at arch!)
    const p1 = planFn([{ url: "https://cdn.example.invalid/couple-1.webp", alt: "Ảnh 1" }]);
    expect(p1.heroImage?.url).toBe("https://cdn.example.invalid/couple-1.webp");
    expect(p1.archImage).toBeNull();
    expect(p1.albumImages).toEqual([]);
    expect(p1.venueImage).toBeNull();
    expect(p1.dressImages).toEqual([]);

    // 3 images -> hero=img[0], arch=img[1], album=all 3, venue & dress remain unguessed
    const p3 = planFn([
      { url: "https://cdn.example.invalid/1.webp" },
      { url: "https://cdn.example.invalid/2.webp" },
      { url: "https://cdn.example.invalid/3.webp" },
    ]);
    expect(p3.heroImage?.url).toBe("https://cdn.example.invalid/1.webp");
    expect(p3.archImage?.url).toBe("https://cdn.example.invalid/2.webp");
    expect(p3.albumImages.map((x) => x.url)).toEqual([
      "https://cdn.example.invalid/1.webp",
      "https://cdn.example.invalid/2.webp",
      "https://cdn.example.invalid/3.webp",
    ]);
    expect(p3.venueImage).toBeNull();
    expect(p3.dressImages).toEqual([]);
  });

  it("T0 R1 P1: editing URL input to invalid URL after WB-05 recognition blocks immediate Create/Attach; valid alias attaches to exact wedding", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    // Step 1: Recognized WB-05 initially
    const initial = resolveRegisteredTemplateInput("WB-05");
    expect(initial.ok).toBe(true);

    // Step 2: User edits URL input to invalid external URL without clicking Recognize, then immediately clicks Create/Attach
    const afterInvalidEdit = validateTemplateLinkAction("https://evil.example/hijack");
    expect(afterInvalidEdit.ok).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Step 3: User changes input to valid registered alias -> resolves & attaches to exact target wedding
    const validAlias = validateTemplateLinkAction("noir-editorial@14.0");
    expect(validAlias.ok).toBe(true);
    if (validAlias.ok) {
      setApiBaseUrl("https://wedding-core-preview.wedding-core.workers.dev");
      const gen = sessionStore.setSession("attach-tok", "2027-01-01T00:00:00Z");
      fetchSpy.mockResolvedValueOnce(
        new Response(JSON.stringify({ wedding: { id: "wed_target_99" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
      await adminApi.patchWedding(
        "wed_target_99",
        { templateId: validAlias.entry.id, templateVersion: validAlias.entry.version },
        { expectedSessionGen: gen },
      );
      expect(fetchSpy).toHaveBeenCalledTimes(1);
      const [calledUrl, calledInit] = fetchSpy.mock.calls[0]!;
      expect(String(calledUrl)).toContain("/api/v1/admin/weddings/wed_target_99");
      expect(JSON.parse(String(calledInit?.body))).toEqual({
        templateId: "noir-editorial",
        templateVersion: "14.0",
      });
      sessionStore.clear();
    }

    fetchSpy.mockRestore();
  });

  it("T0 R2 P1: defaults to WB-05 V14, blocks ivory/minimal/floral without guest renderer, and guest-bootstrap never injects <base href>", () => {
    expect(DEFAULT_TEMPLATE_ID).toBe("noir-editorial");
    expect(DEFAULT_TEMPLATE_VERSION).toBe("14.0");

    // Templates without guest renderer MUST be blocked in link/alias validation & publish check
    expect(validateTemplateLinkAction("ivory").ok).toBe(false);
    expect(validateTemplateLinkAction("minimal").ok).toBe(false);
    expect(validateTemplateLinkAction("floral").ok).toBe(false);
    expect(hasGuestRendererForTemplate("ivory", "1")).toBe(false);
    expect(hasGuestRendererForTemplate("noir-editorial", "14.0")).toBe(true);
    expect(hasGuestRendererForTemplate("noir-editorial", "15.0")).toBe(false);

    // guest-bootstrap.js and guest.html must NEVER inject <base href> (protects #names anchor & SVG <use>)
    const bootstrapCode = fs.readFileSync(
      path.resolve(process.cwd(), "../templates/public/guest-bootstrap.js"),
      "utf8",
    );
    expect(bootstrapCode).not.toContain('createElement("base")');
    expect(bootstrapCode).not.toContain("createElement('base')");
  });

  it("E1 Visual Editor: undo/redo stack, explicit WB-05 schema slots, and explicit imageSlots with crop/zoom & cleared hero", () => {
    const schema = getEditableSchemaForTemplate("noir-editorial", "14.0");
    expect(schema).toBe(WB05_V14_EDITABLE_SCHEMA);
    expect(getEditableSchemaForTemplate("ivory", "1")).toBeNull();

    // Verify no venue image slot exists in schema & couple names bind to single Core fields
    const allSlots = schema!.sections.flatMap((s) => s.slots);
    expect(allSlots.some((s) => s.key === ("venue" as unknown))).toBe(false);
    expect(allSlots.find((s) => s.key === "hero.groom")?.coreField).toBe("groomName");
    expect(allSlots.find((s) => s.key === "hero.bride")?.coreField).toBe("brideName");

    // Undo / Redo stack check
    const stack = new EditorUndoStack();
    const s0 = {
      brideName: "Minh Anh",
      groomName: "Hoàng Nam",
      story: "Lời ngỏ 1",
      visualOverrides: createEmptyVisualOverrides("noir-editorial", "14.0"),
    };
    stack.push(s0);
    const s1 = {
      ...s0,
      groomName: "Quốc Bảo",
      visualOverrides: {
        ...createEmptyVisualOverrides("noir-editorial", "14.0"),
        textSlots: { "hero.groom": { color: "#9F1239", fontSizeScale: 1.15 } },
      },
    };
    expect(stack.canUndo()).toBe(true);
    const undone = stack.undo(s1);
    expect(undone?.groomName).toBe("Hoàng Nam");
    expect(undone?.visualOverrides.textSlots["hero.groom"]).toBeUndefined();
    expect(stack.canRedo()).toBe(true);
    const redone = stack.redo(undone!);
    expect(redone?.groomName).toBe("Quốc Bảo");
    expect(redone?.visualOverrides.textSlots["hero.groom"]?.color).toBe("#9F1239");

    // WB-05 live resolver explicit imageSlots (crop/zoom + explicit clear without demo fallback)
    const resolverCode = fs.readFileSync(
      path.resolve(process.cwd(), "../templates/public/templates/noir-editorial/14.0/wb05-live-resolver.js"),
      "utf8",
    );
    const sandbox: Record<string, unknown> = { URL };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(resolverCode, sandbox);
    const planFn = sandbox.planWb05WeddingImages as (
      images: Array<{ id?: string; url: string; alt?: string }>,
      slots?: Record<string, { mode?: string; mediaId?: string; url?: string; alt?: string; posX?: number; posY?: number; zoom?: number }>,
    ) => {
      heroImage: { url: string; posX: number; posY: number; zoom: number } | null;
      archImage: { url: string; posX: number; posY: number; zoom: number } | null;
      albumImages: Array<{ url: string; posX: number; posY: number; zoom: number }>;
      venueImage: null;
      dressImages: never[];
    };

    const weddingMedia = [
      { id: "m1", url: "https://cdn.example.invalid/m1.webp", alt: "Ảnh 1" },
      { id: "m2", url: "https://cdn.example.invalid/m2.webp", alt: "Ảnh 2" },
      { id: "m3", url: "https://cdn.example.invalid/m3.webp", alt: "Ảnh 3" },
      { id: "m4", url: "https://cdn.example.invalid/m4.webp", alt: "Ảnh 4" },
    ];

    // 1. Registered media selection works with crop/zoom
    const withExplicit = planFn(weddingMedia, {
      hero: { mode: "selected", mediaId: "m2", url: "https://cdn.example.invalid/m2.webp", posX: 35, posY: 25, zoom: 1.4 },
      arch: { mode: "selected", mediaId: "m3", url: "https://cdn.example.invalid/m3.webp", posX: 60, posY: 40, zoom: 1.2 },
    });
    expect(withExplicit.heroImage).toMatchObject({
      url: "https://cdn.example.invalid/m2.webp",
      posX: 35,
      posY: 25,
      zoom: 1.4,
    });
    expect(withExplicit.archImage?.url).toBe("https://cdn.example.invalid/m3.webp");
    expect(withExplicit.venueImage).toBeNull();

    // 2. P1 Media Membership: foreign URL NOT in weddingMedia is strictly rejected!
    const withForeign = planFn(weddingMedia, {
      hero: { mode: "selected", url: "https://evil.example.invalid/foreign.webp", posX: 20, posY: 20, zoom: 1.1 },
    });
    expect(withForeign.heroImage?.url).toBe("https://cdn.example.invalid/m1.webp");

    // 3. Explicitly cleared hero -> null (no fallback to demo or images[0]!)
    const clearedHero = planFn(weddingMedia, { hero: { mode: "cleared" } });
    expect(clearedHero.heroImage).toBeNull();

    // 4. P1 Crop-Only on gallery-1 preserves gallery-1 default AND preserves gallery-2..4!
    const cropOnlyOverrides = {
      "gallery-1": { mode: "unset" as const, posX: 25, posY: 75, zoom: 1.35 },
    };
    const guestCrop = planFn(weddingMedia, cropOnlyOverrides);
    const editorCrop = resolveEffectiveImageSlots(weddingMedia, cropOnlyOverrides);
    expect(guestCrop.albumImages).toHaveLength(4);
    expect(guestCrop.albumImages[0]).toMatchObject({
      url: "https://cdn.example.invalid/m1.webp",
      posX: 25,
      posY: 75,
      zoom: 1.35,
    });
    expect(guestCrop.albumImages.map((x) => x.url)).toEqual([
      editorCrop["gallery-1"].url,
      editorCrop["gallery-2"].url,
      editorCrop["gallery-3"].url,
      editorCrop["gallery-4"].url,
    ]);

    // 5. P1 Clear ONLY gallery-2 -> hides ONLY gallery-2, keeps gallery-1, gallery-3, gallery-4!
    const clearOneOverrides = {
      "gallery-2": { mode: "cleared" as const },
    };
    const guestClearOne = planFn(weddingMedia, clearOneOverrides);
    const editorClearOne = resolveEffectiveImageSlots(weddingMedia, clearOneOverrides);
    expect(editorClearOne["gallery-2"].status).toBe("cleared");
    expect(editorClearOne["gallery-2"].url).toBeNull();
    expect(guestClearOne.albumImages.map((x) => x.url)).toEqual([
      "https://cdn.example.invalid/m1.webp",
      "https://cdn.example.invalid/m3.webp",
      "https://cdn.example.invalid/m4.webp",
    ]);

    // 6. P1 Exact Editor <-> Guest parity across 0, 1, 2, 3, 4 images (zero overrides)
    for (const count of [0, 1, 2, 3, 4]) {
      const slice = weddingMedia.slice(0, count);
      const gPlan = planFn(slice, {});
      const ePlan = resolveEffectiveImageSlots(slice, {});
      expect(ePlan.hero.url).toBe(gPlan.heroImage?.url ?? null);
      expect(ePlan.arch.url).toBe(gPlan.archImage?.url ?? null);
      const editorAlbumUrls = (["gallery-1", "gallery-2", "gallery-3", "gallery-4"] as const)
        .map((k) => ePlan[k].url)
        .filter((u): u is string => Boolean(u));
      expect(editorAlbumUrls).toEqual(gPlan.albumImages.map((x) => x.url));
    }
  });

  it("E1 Vòng 2: uploadMediaFile enforces session generation guard (no stale cross-session upload)", async () => {
    setApiBaseUrl("https://wedding-core-preview.wedding-core.workers.dev");
    const gen1 = sessionStore.setSession("upload-tok-1", "2027-01-01T00:00:00Z");
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    // Session rotates (logout / relogin) before upload starts -> MUST abort with 0 fetch calls
    sessionStore.clear();
    sessionStore.setSession("upload-tok-2", "2027-01-02T00:00:00Z");
    const fakeFile = new File([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], "test.png", { type: "image/png" });
    await expect(
      adminApi.uploadMediaFile("wed_A", fakeFile, "Alt", { expectedSessionGen: gen1 }),
    ).rejects.toMatchObject({ isAborted: true });
    expect(fetchSpy).not.toHaveBeenCalled();

    fetchSpy.mockRestore();
    sessionStore.clear();
  });

  it("E1 Vòng 3: 2 -> 1 -> 0 album transitions keep 1-image album visible (static), support rotate parity & preserve aspect ratio on compress", () => {
    const resolverCode = fs.readFileSync(
      path.resolve(process.cwd(), "../templates/public/templates/noir-editorial/14.0/wb05-live-resolver.js"),
      "utf8",
    );
    const sandbox: Record<string, unknown> = { URL };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(resolverCode, sandbox);
    const planFn = sandbox.planWb05WeddingImages as (
      images: Array<{ id?: string; url: string; alt?: string }>,
      slots?: Record<string, { mode?: string; mediaId?: string; url?: string; posX?: number; posY?: number; zoom?: number; rotate?: number }>,
    ) => {
      heroImage: { url: string; rotate: number } | null;
      albumImages: Array<{ url: string; rotate: number }>;
    };

    const twoImgs = [
      { id: "m1", url: "https://cdn.example.invalid/1.webp", alt: "Ảnh 1" },
      { id: "m2", url: "https://cdn.example.invalid/2.webp", alt: "Ảnh 2" },
    ];

    // 2 -> 1: clear gallery-1, rotate gallery-2 by 90deg -> albumImages has 1 image (NOT hidden!)
    const oneLeftOv = {
      "gallery-1": { mode: "cleared" as const },
      "gallery-2": { mode: "unset" as const, rotate: 90, zoom: 1.2 },
    };
    const guest1 = planFn(twoImgs, oneLeftOv);
    const editor1 = resolveEffectiveImageSlots(twoImgs, oneLeftOv);
    expect(guest1.albumImages).toHaveLength(1);
    expect(guest1.albumImages[0]?.url).toBe("https://cdn.example.invalid/2.webp");
    expect(guest1.albumImages[0]?.rotate).toBe(90);
    expect(editor1["gallery-1"].url).toBeNull();
    expect(editor1["gallery-2"].url).toBe("https://cdn.example.invalid/2.webp");
    expect(editor1["gallery-2"].rotate).toBe(90);

    // 1 -> 0: clear gallery-2 as well -> albumImages has 0 images (now section hides)
    const zeroLeftOv = {
      "gallery-1": { mode: "cleared" as const },
      "gallery-2": { mode: "cleared" as const },
    };
    const guest0 = planFn(twoImgs, zeroLeftOv);
    expect(guest0.albumImages).toHaveLength(0);

    // Verify wb05-live-resolver.js shows album section when albumImages.length >= 1 (static for 1, carousel for >= 2)
    expect(resolverCode).toContain("plan.albumImages.length >= 1");
    expect(resolverCode).toContain('albumSection.classList.toggle("is-single", isSingle)');

    // Aspect-ratio-preserving compression sizing check
    expect(fitDimensionsKeepingAspect(4000, 3000, 1600)).toEqual({ width: 1600, height: 1200 });
    expect(fitDimensionsKeepingAspect(1200, 1600, 1000)).toEqual({ width: 750, height: 1000 });
    expect(fitDimensionsKeepingAspect(800, 600, 1600)).toEqual({ width: 800, height: 600 });
  });

  it("E1 Vòng 4 P1: EXIF orientation 1..8 parsing, upright dimension swap & transforms, loop-free MediaBlobHydrator, and rotation cover-scale parity", async () => {
    // 1. Build synthetic JPEG APP1 EXIF with Orientation 1..8 (Little-Endian & Big-Endian)
    const makeExifJpeg = (orientation: number, littleEndian: boolean) => {
      const buf = new Uint8Array(40);
      const view = new DataView(buf.buffer);
      buf[0] = 0xff; buf[1] = 0xd8; // SOI
      buf[2] = 0xff; buf[3] = 0xe1; // APP1
      view.setUint16(4, 34, false); // segment length
      buf.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], 6); // "Exif\0\0"
      const tiff = 12;
      if (littleEndian) {
        buf[tiff] = 0x49; buf[tiff + 1] = 0x49; // II
      } else {
        buf[tiff] = 0x4d; buf[tiff + 1] = 0x4d; // MM
      }
      view.setUint16(tiff + 2, 42, littleEndian);
      view.setUint32(tiff + 4, 8, littleEndian); // IFD0 offset
      const ifd = tiff + 8;
      view.setUint16(ifd, 1, littleEndian); // 1 entry
      view.setUint16(ifd + 2, 0x0112, littleEndian); // Orientation tag (entryOff + 0)
      view.setUint16(ifd + 4, 3, littleEndian); // SHORT (entryOff + 2)
      view.setUint32(ifd + 6, 1, littleEndian); // count=1 (entryOff + 4)
      view.setUint16(ifd + 10, orientation, littleEndian); // value (entryOff + 8)
      buf[38] = 0xff; buf[39] = 0xd9; // EOI
      return buf;
    };

    for (let o = 1; o <= 8; o++) {
      expect(readJpegExifOrientation(makeExifJpeg(o, true))).toBe(o);
      expect(readJpegExifOrientation(makeExifJpeg(o, false))).toBe(o);
      const dims = computeOrientedDimensions(120, 70, o);
      if (o >= 5) {
        expect(dims).toEqual({ width: 70, height: 120 });
      } else {
        expect(dims).toEqual({ width: 120, height: 70 });
      }
      const calls: number[][] = [];
      applyExifOrientationTransform(
        { transform: (...args: number[]) => calls.push(args) },
        dims.width,
        dims.height,
        o,
      );
      expect(calls).toHaveLength(1);
    }

    // 2. P1 MediaBlobHydrator: offline / 401 / 404 NEVER loops infinitely even when onStateChanged triggers re-hydrate!
    const hydrator = new MediaBlobHydrator();
    let fetchCount = 0;
    let renderCount = 0;
    const triggerHydrate = async () => {
      await hydrator.hydrate({
        sessionGen: 1,
        weddingId: "wed_A",
        mediaIds: ["m1", "m2"],
        fetchBlob: async () => {
          fetchCount += 1;
          throw new Error("Offline / 404");
        },
        isStillActive: () => true,
        onStateChanged: () => {
          renderCount += 1;
          // Simulate render() calling hydrateEditorMediaBlobs() again immediately!
          void triggerHydrate();
        },
      });
    };
    await triggerHydrate();
    // Exactly 1 fetch per mediaId (2 total), 1 render, ZERO infinite loop!
    expect(fetchCount).toBe(2);
    expect(renderCount).toBe(1);
    expect(hydrator.hasAnyError(1, "wed_A")).toBe(true);

    // Calling hydrate again while errored -> 0 additional fetches!
    await triggerHydrate();
    expect(fetchCount).toBe(2);

    // Manual retry clears errors & performs 1 controlled fetch per mediaId
    hydrator.clearErrorsForWedding(1, "wed_A");
    await hydrator.hydrate({
      sessionGen: 1,
      weddingId: "wed_A",
      mediaIds: ["m1"],
      fetchBlob: async () => {
        fetchCount += 1;
        return new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });
      },
      isStillActive: () => true,
      createObjectUrl: () => "blob:mock-m1",
    });
    expect(fetchCount).toBe(3);
    expect(hydrator.getObjectUrlMap().get("m1")).toBe("blob:mock-m1");

    // Wedding switch / logout revokes ObjectURLs cleanly
    const revoked: string[] = [];
    hydrator.reset((u) => revoked.push(u));
    expect(revoked).toEqual(["blob:mock-m1"]);
    expect(hydrator.getObjectUrlMap().size).toBe(0);

    // 3. P2 Rotation cover-scale geometry: 0 blank gaps at 0/45/90/180 deg, exact Admin <-> WB-05 parity!
    const resolverCode = fs.readFileSync(
      path.resolve(process.cwd(), "../templates/public/templates/noir-editorial/14.0/wb05-live-resolver.js"),
      "utf8",
    );
    const sandbox: Record<string, unknown> = { URL };
    sandbox.globalThis = sandbox;
    vm.runInNewContext(resolverCode, sandbox);
    const wb05CoverScale = sandbox.computeCoverScaleForRotation as (
      w: number,
      h: number,
      z: number,
      rot: number,
    ) => number;

    for (const [w, h] of [
      [300, 450],
      [450, 300],
      [300, 400],
    ] as const) {
      for (const deg of [0, 45, 90, 180]) {
        const adminScale = computeCoverScaleForRotation(w, h, 1.35, deg);
        const guestScale = wb05CoverScale(w, h, 1.35, deg);
        expect(adminScale).toBe(guestScale);
      }
    }
    // Exact Dot example: 300x450 rotated 90 deg at zoom 1.0 needs scale 1.5 (300*1.5 = 450 -> 0px gap!)
    expect(computeCoverScaleForRotation(300, 450, 1.0, 90)).toBe(1.5);
    expect(computeCoverScaleForRotation(300, 450, 1.35, 90)).toBe(2.025);
    expect(computeCoverScaleForRotation(300, 450, 1.35, 0)).toBe(1.35);
    expect(computeCoverScaleForRotation(300, 450, 1.35, 180)).toBe(1.35);

    // Rotated drag-to-pan maps visual drag direction cleanly
    const rot90Drag = mapRotatedDragDelta(10, 0, 90);
    expect(Math.round(rot90Drag.dxLocal)).toBe(0);
    expect(Math.round(rot90Drag.dyLocal)).toBe(-10);
  });

  it("E1 Vòng 5 P2: parses EXIF orientation 1..8 for JPEG (>64 KiB APP15 before APP1), PNG (eXIf), and WebP (EXIF) + asymmetric red/blue pixel mapping", () => {
    const makeTiffPayload = (orientation: number, littleEndian: boolean) => {
      const tiff = new Uint8Array(26);
      const view = new DataView(tiff.buffer);
      if (littleEndian) {
        tiff[0] = 0x49; tiff[1] = 0x49; // II
      } else {
        tiff[0] = 0x4d; tiff[1] = 0x4d; // MM
      }
      view.setUint16(2, 42, littleEndian);
      view.setUint32(4, 8, littleEndian); // IFD0 offset
      view.setUint16(8, 1, littleEndian); // 1 entry
      view.setUint16(10, 0x0112, littleEndian); // Orientation
      view.setUint16(12, 3, littleEndian); // SHORT
      view.setUint32(14, 1, littleEndian); // count=1
      view.setUint16(18, orientation, littleEndian);
      return tiff;
    };

    // 1. JPEG with 65,530-byte APP15 segment BEFORE APP1 (total > 66 KiB — past old 64 KiB slice!)
    const app15PayloadLen = 65500;
    const app15SegLen = 2 + app15PayloadLen;
    const tiff6 = makeTiffPayload(6, true);
    const app1SegLen = 2 + 6 + tiff6.length;
    const bigJpeg = new Uint8Array(2 + 2 + app15SegLen + 2 + app1SegLen + 2);
    const jView = new DataView(bigJpeg.buffer);
    let p = 0;
    bigJpeg[p++] = 0xff; bigJpeg[p++] = 0xd8; // SOI
    bigJpeg[p++] = 0xff; bigJpeg[p++] = 0xef; // APP15
    jView.setUint16(p, app15SegLen, false); p += 2 + app15PayloadLen;
    bigJpeg[p++] = 0xff; bigJpeg[p++] = 0xe1; // APP1 after 65 KiB!
    jView.setUint16(p, app1SegLen, false); p += 2;
    bigJpeg.set([0x45, 0x78, 0x69, 0x66, 0x00, 0x00], p); p += 6;
    bigJpeg.set(tiff6, p); p += tiff6.length;
    bigJpeg[p++] = 0xff; bigJpeg[p++] = 0xd9; // EOI
    expect(bigJpeg.byteLength).toBeGreaterThan(65536);
    expect(readImageExifOrientation(bigJpeg, "image/jpeg")).toBe(6);

    // 2. PNG with eXIf chunk across all orientations 1..8 (II & MM)
    const makePngWithExif = (orientation: number, littleEndian: boolean) => {
      const tiff = makeTiffPayload(orientation, littleEndian);
      const png = new Uint8Array(8 + (12 + tiff.length) + 12);
      const v = new DataView(png.buffer);
      png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
      v.setUint32(8, tiff.length, false);
      png.set([0x65, 0x58, 0x49, 0x66], 12); // "eXIf"
      png.set(tiff, 16);
      const iendPos = 8 + 12 + tiff.length;
      v.setUint32(iendPos, 0, false);
      png.set([0x49, 0x45, 0x4e, 0x44], iendPos + 4); // "IEND"
      return png;
    };

    // 3. WebP with EXIF chunk (both raw TIFF and "Exif\0\0" prefixed) across all orientations 1..8
    const makeWebpWithExif = (orientation: number, withExifHeader: boolean) => {
      const tiff = makeTiffPayload(orientation, true);
      const payload = withExifHeader
        ? new Uint8Array([0x45, 0x78, 0x69, 0x66, 0x00, 0x00, ...tiff])
        : tiff;
      const padded = payload.length + (payload.length % 2);
      const webp = new Uint8Array(12 + 8 + padded);
      const v = new DataView(webp.buffer);
      webp.set([0x52, 0x49, 0x46, 0x46], 0); // RIFF
      v.setUint32(4, 4 + 8 + padded, true);
      webp.set([0x57, 0x45, 0x42, 0x50], 8); // WEBP
      webp.set([0x45, 0x58, 0x49, 0x46], 12); // EXIF
      v.setUint32(16, payload.length, true);
      webp.set(payload, 20);
      return webp;
    };

    for (let o = 1; o <= 8; o++) {
      expect(readPngExifOrientation(makePngWithExif(o, true))).toBe(o);
      expect(readImageExifOrientation(makePngWithExif(o, false), "image/png")).toBe(o);
      expect(readWebpExifOrientation(makeWebpWithExif(o, false))).toBe(o);
      expect(readImageExifOrientation(makeWebpWithExif(o, true), "image/webp")).toBe(o);
    }

    // 4. Asymmetric red/blue pixel mapping check for Orientation = 6 (90 CW) on raw 120x70 -> upright 70x120
    let mat: [number, number, number, number, number, number] = [1, 0, 0, 1, 0, 0];
    applyExifOrientationTransform(
      { transform: (a, b, c, d, e, f) => { mat = [a, b, c, d, e, f]; } },
      70,
      120,
      6,
    );
    const mapPt = (x: number, y: number) => ({
      x: mat[0] * x + mat[2] * y + mat[4],
      y: mat[1] * x + mat[3] * y + mat[5],
    });
    // Raw top-left (red: 0,0) -> upright top-right (70, 0); raw bottom-right (blue: 120,70) -> upright bottom-left (0, 120)
    expect(mapPt(0, 0)).toEqual({ x: 70, y: 0 });
    expect(mapPt(120, 70)).toEqual({ x: 0, y: 120 });
  });

  it("Champagne Paper V18: registered in catalog/editor/renderer-registry, demo-free guest.html, and strict image isolation", () => {
    // 1. Catalog & alias/URL validation (keeps WB-05 V14 intact and blocks unknown versions)
    const byAlias = resolveRegisteredTemplateInput("champagne-paper@18.0");
    expect(byAlias.ok).toBe(true);
    if (byAlias.ok) {
      expect(byAlias.entry.id).toBe("champagne-paper");
      expect(byAlias.entry.version).toBe("18.0");
      expect(byAlias.entry.hasGuestRenderer).toBe(true);
    }
    expect(resolveRegisteredTemplateInput("CP-18").ok).toBe(true);
    expect(
      resolveRegisteredTemplateInput(`${TEMPLATES_PREVIEW_ORIGIN}/templates/champagne-paper/18.0/`).ok,
    ).toBe(true);
    expect(resolveRegisteredTemplateInput("champagne-paper@19.0").ok).toBe(false);
    expect(hasGuestRendererForTemplate("champagne-paper", "18.0")).toBe(true);
    expect(hasGuestRendererForTemplate("champagne-paper", "19.0")).toBe(false);
    expect(hasGuestRendererForTemplate("noir-editorial", "14.0")).toBe(true);

    // 2. Editable schema registered cleanly
    expect(getEditableSchemaForTemplate("champagne-paper", "18.0")).toBe(
      CHAMPAGNE_V18_EDITABLE_SCHEMA,
    );

    // 3. Renderer registry dispatches both WB-05@14.0 and Champagne@18.0 strictly
    const regCode = fs.readFileSync(
      path.resolve(process.cwd(), "../templates/public/renderer-registry.js"),
      "utf8",
    );
    const regSandbox: Record<string, unknown> = {};
    regSandbox.globalThis = regSandbox;
    vm.runInNewContext(regCode, regSandbox);
    const regApi = regSandbox.WeddingTemplateRendererRegistry as {
      resolveRendererForSnapshot: (id: string, v: string) => { id: string; version: string; hydratorFn: string } | null;
    };
    expect(regApi.resolveRendererForSnapshot("champagne-paper", "18.0")?.hydratorFn).toBe(
      "hydrateChampagneV18Invitation",
    );
    expect(regApi.resolveRendererForSnapshot("noir-editorial", "14.0")?.hydratorFn).toBe(
      "hydrateWb05Invitation",
    );
    expect(regApi.resolveRendererForSnapshot("champagne-paper", "19.0")).toBeNull();

    // 4. guest.html has ZERO demo couple/venue photos and ZERO demo couple/guest names
    const guestHtml = fs.readFileSync(
      path.resolve(process.cwd(), "../templates/public/templates/champagne-paper/18.0/guest.html"),
      "utf8",
    );
    expect(guestHtml).not.toContain("couple-720.webp");
    expect(guestHtml).not.toContain("venue-720.webp");
    expect(guestHtml).not.toContain("Minh Khang");
    expect(guestHtml).not.toContain("An Nhi");
    expect(guestHtml).not.toContain("Bạn Gia Hân");
    // Decorative independent alpha hand layers MUST be preserved
    expect(guestHtml).toContain("hands-groom-alpha.webp");
    expect(guestHtml).toContain("hands-bride-alpha.webp");

    // 5. champagne-live-resolver.js strict image isolation (0 foreign URLs, 0 guessed venue photos)
    const resolverCode = fs.readFileSync(
      path.resolve(process.cwd(), "../templates/public/templates/champagne-paper/18.0/champagne-live-resolver.js"),
      "utf8",
    );
    const resSandbox: Record<string, unknown> = { URL };
    resSandbox.globalThis = resSandbox;
    vm.runInNewContext(resolverCode, resSandbox);
    const planFn = resSandbox.planChampagneV18Images as (
      imgs: Array<{ url: string; alt?: string }>,
      slots?: Record<string, { mode?: string; url?: string }>,
    ) => {
      heroPhoto: { url: string } | null;
      venuePhoto: { url: string } | null;
    };
    const p0 = planFn([]);
    expect(p0.heroPhoto).toBeNull();
    expect(p0.venuePhoto).toBeNull();
    const p1 = planFn([{ url: "https://cdn.example.invalid/a.webp", alt: "Ảnh A" }], {
      "hero.photo": { mode: "selected", url: "https://evil.example.invalid/foreign.webp" },
    });
    // Foreign URL rejected -> falls back to wedding's own image[0], venue stays null
    expect(p1.heroPhoto?.url).toBe("https://cdn.example.invalid/a.webp");
    expect(p1.venuePhoto).toBeNull();
  });
});
