import type { RsvpsResponse, WeddingListItem } from "./types";

export interface DashboardMetricsResult {
  status: "loading" | "ready" | "error";
  totalGuests: number | null;
  totalRsvps: number | null;
  countedWeddings: number;
  eligibleWeddings: number;
  failedWeddings: number;
}

/**
 * Aggregates real guest & RSVP totals across ALL non-purged weddings in bounded chunks (5 at a time).
 * Never silently truncates at 15 weddings and NEVER treats failed API calls as 0:
 * if any wedding count fails, status becomes "error" and totals become null ("Không xác định").
 */
export async function aggregateDashboardMetrics(
  weddings: WeddingListItem[],
  fetchCounts: (weddingId: string) => Promise<{ guests: number; rsvps: number }>,
  shouldAbort: () => boolean,
): Promise<DashboardMetricsResult | null> {
  const eligible = weddings.filter((w) => w.lifecycleState !== "purged");
  if (eligible.length === 0) {
    return {
      status: "ready",
      totalGuests: 0,
      totalRsvps: 0,
      countedWeddings: 0,
      eligibleWeddings: 0,
      failedWeddings: 0,
    };
  }

  let totalGuests = 0;
  let totalRsvps = 0;
  let countedWeddings = 0;
  let failedWeddings = 0;

  const CHUNK_SIZE = 5;
  for (let i = 0; i < eligible.length; i += CHUNK_SIZE) {
    if (shouldAbort()) return null;
    const slice = eligible.slice(i, i + CHUNK_SIZE);
    const settled = await Promise.allSettled(slice.map((w) => fetchCounts(w.id)));
    if (shouldAbort()) return null;

    for (const r of settled) {
      if (r.status === "fulfilled") {
        totalGuests += r.value.guests;
        totalRsvps += r.value.rsvps;
        countedWeddings += 1;
      } else {
        failedWeddings += 1;
      }
    }
  }

  if (failedWeddings > 0) {
    return {
      status: "error",
      totalGuests: null,
      totalRsvps: null,
      countedWeddings,
      eligibleWeddings: eligible.length,
      failedWeddings,
    };
  }

  return {
    status: "ready",
    totalGuests,
    totalRsvps,
    countedWeddings,
    eligibleWeddings: eligible.length,
    failedWeddings: 0,
  };
}

/**
 * Deterministic binding key tying a CSV preview result to the exact (weddingId, csvText, strategy).
 * Any change to wedding, CSV text, or duplicateStrategy invalidates the previous preview.
 */
export function buildCsvPreviewBindingKey(
  weddingId: string,
  csvText: string,
  strategy: "create_separate" | "overwrite_existing",
): string {
  return `${weddingId}::${strategy}::${csvText.trim()}`;
}

/**
 * Context-guarded async CSV file reader + idempotency key hash.
 * Reads into local variables and verifies `isContextStillValid()` AFTER every await
 * so switching wedding (A -> B), switching tab, or logout/relogin NEVER leaks CSV across contexts.
 */
export async function readCsvFileGuarded(
  readText: () => Promise<string>,
  hashFn: (input: string) => Promise<string>,
  weddingId: string,
  isContextStillValid: () => boolean,
): Promise<{ csvText: string; idempotencyKey: string } | null> {
  if (!isContextStillValid()) return null;
  const csvText = await readText();
  if (!isContextStillValid()) return null;
  const hash = await hashFn(`${weddingId}::${csvText}`);
  if (!isContextStillValid()) return null;
  return { csvText, idempotencyKey: `admin-${hash}` };
}

/**
 * Context-guarded async CSV commit preparation + execution.
 * Computes fallback idempotency key into a local variable and verifies `isContextStillValid()`
 * BEFORE calling `commitFn` AND AFTER `commitFn` resolves so logout/relogin during hashing
 * can NEVER execute commitCsv under a newer session's token.
 */
export async function executeCsvCommitGuarded<T>(
  params: {
    weddingId: string;
    csvSnapshot: string;
    existingIdempotencyKey: string;
    strategy: "create_separate" | "overwrite_existing";
  },
  hashFn: (input: string) => Promise<string>,
  commitFn: (idempotencyKey: string) => Promise<T>,
  isContextStillValid: () => boolean,
): Promise<{ idempotencyKey: string; result: T } | null> {
  if (!isContextStillValid()) return null;
  const idemKey =
    params.existingIdempotencyKey.trim() ||
    `admin-${await hashFn(`${params.weddingId}::${params.csvSnapshot.trim()}`)}`;
  if (!isContextStillValid()) return null;
  const result = await commitFn(idemKey);
  if (!isContextStillValid()) return null;
  return { idempotencyKey: idemKey, result };
}

export interface SaveDraftOutcome {
  ok: boolean;
  savedDraftVersion: number;
  hasNewerEdits: boolean;
  abortedByContext?: boolean;
}

export type PublishGuardedOutcome<T> =
  | {
      status: "published";
      result: T;
      publishedDraftVersion: number;
      hasNewerEditsAfterPublish: boolean;
    }
  | { status: "aborted_context" }
  | { status: "save_failed" }
  | { status: "newer_edits_pending" };

/**
 * Context-guarded Save -> Publish pipeline (Dot UI Polish P0 + R2 P0/1 fix).
 * - Captures sessionGeneration, weddingId, and draftVersion BEFORE any await.
 * - If unsaved changes exist, saves that exact draft snapshot first and verifies
 *   save succeeded, context is still unchanged (same session + same wedding),
 *   and no newer user edits arrived while saving before calling `publishFn`.
 * - After `publishFn` resolves (deferred ACK), checks whether newer user edits
 *   arrived during publish (`hasNewerEditsAfterPublish`) so callers preserve
 *   the newer draft and dirty state without overwriting or auto-republishing.
 */
export async function executePublishWeddingGuarded<T>(
  params: {
    weddingId: string;
    startSessionGen: number;
    hasUnsavedChanges: boolean;
  },
  deps: {
    isContextStillValid: () => boolean;
    getDraftVersion: () => number;
    saveDraft: (weddingId: string, expectedSessionGen: number) => Promise<SaveDraftOutcome>;
    publishFn: (weddingId: string, expectedSessionGen: number) => Promise<T>;
  },
): Promise<PublishGuardedOutcome<T>> {
  if (!deps.isContextStillValid()) {
    return { status: "aborted_context" };
  }

  let versionToPublish = deps.getDraftVersion();

  if (params.hasUnsavedChanges) {
    const saveRes = await deps.saveDraft(params.weddingId, params.startSessionGen);
    if (!deps.isContextStillValid() || saveRes.abortedByContext) {
      return { status: "aborted_context" };
    }
    if (!saveRes.ok) {
      return { status: "save_failed" };
    }
    if (saveRes.hasNewerEdits || deps.getDraftVersion() !== saveRes.savedDraftVersion) {
      return { status: "newer_edits_pending" };
    }
    versionToPublish = saveRes.savedDraftVersion;
  } else if (deps.getDraftVersion() !== versionToPublish) {
    return { status: "newer_edits_pending" };
  }

  if (!deps.isContextStillValid()) {
    return { status: "aborted_context" };
  }

  const result = await deps.publishFn(params.weddingId, params.startSessionGen);
  if (!deps.isContextStillValid()) {
    return { status: "aborted_context" };
  }

  const hasNewerEditsAfterPublish = deps.getDraftVersion() !== versionToPublish;
  return {
    status: "published",
    result,
    publishedDraftVersion: versionToPublish,
    hasNewerEditsAfterPublish,
  };
}

export interface EventResponseBreakdown {
  eventId: string;
  eventTitle: string;
  attendingCount: number;
  declinedCount: number;
  maybeCount: number;
  attendingPartySize: number;
}

export interface ResponseMetricsSummary {
  /** Exact all-pages totals aggregated from API `summaryByEvent` (responses per event, NOT distinct guests). */
  attendingResponses: number;
  declinedResponses: number;
  maybeResponses: number;
  attendingPeople: number;
  totalResponses: number;
  /** Distinct guest counts when accurately determinable from available API data; null when multi-event paginated. */
  distinctRespondedGuests: number | null;
  pendingGuests: number | null;
  pendingScopeNote: string;
  perEvent: EventResponseBreakdown[];
  isMultiEvent: boolean;
}

/**
 * Computes honest response metrics using API `summaryByEvent` (all pages) and distinct `guestId`s
 * without fabricating distinct-guest totals when a multi-event wedding spans multiple RSVP pages.
 */
export function computeResponseMetrics(params: {
  rsvpsData: RsvpsResponse | null;
  totalGuests: number | null;
  eventCount: number;
  eventTitlesById?: Record<string, string>;
}): ResponseMetricsSummary {
  const { rsvpsData, totalGuests, eventCount, eventTitlesById = {} } = params;
  const summaryRows = rsvpsData?.summaryByEvent ?? [];
  const pageRsvps = rsvpsData?.rsvps ?? [];
  const totalResponses = rsvpsData?.total ?? pageRsvps.length;

  const attendingResponses = summaryRows.reduce((acc, s) => acc + s.attendingCount, 0);
  const declinedResponses = summaryRows.reduce((acc, s) => acc + s.declinedCount, 0);
  const maybeResponses = summaryRows.reduce((acc, s) => acc + s.maybeCount, 0);
  const attendingPeople = summaryRows.reduce((acc, s) => acc + s.attendingPartySize, 0);

  const perEvent: EventResponseBreakdown[] = summaryRows.map((s) => ({
    eventId: s.eventId,
    eventTitle: eventTitlesById[s.eventId] ?? s.eventId,
    attendingCount: s.attendingCount,
    declinedCount: s.declinedCount,
    maybeCount: s.maybeCount,
    attendingPartySize: s.attendingPartySize,
  }));

  const isMultiEvent = Math.max(eventCount, summaryRows.length) > 1;
  const allResponsesLoaded = pageRsvps.length >= totalResponses;

  let distinctRespondedGuests: number | null = null;
  let pendingGuests: number | null = null;
  let pendingScopeNote = "Chưa có tổng khách mời";

  if (totalGuests !== null) {
    if (allResponsesLoaded) {
      distinctRespondedGuests = new Set(pageRsvps.map((r) => r.guestId)).size;
      pendingGuests = Math.max(0, totalGuests - distinctRespondedGuests);
      pendingScopeNote = `${distinctRespondedGuests}/${totalGuests} khách đã trả lời`;
    } else if (!isMultiEvent) {
      // Single-event wedding: at most 1 RSVP per guest
      distinctRespondedGuests = Math.min(totalGuests, totalResponses);
      pendingGuests = Math.max(0, totalGuests - distinctRespondedGuests);
      pendingScopeNote = `1 sự kiện · ${distinctRespondedGuests}/${totalGuests} khách đã trả lời`;
    } else {
      distinctRespondedGuests = null;
      pendingGuests = null;
      pendingScopeNote = `Nhiều buổi (${totalResponses} lượt / ${totalGuests} khách) — xem chi tiết theo từng buổi`;
    }
  }

  return {
    attendingResponses,
    declinedResponses,
    maybeResponses,
    attendingPeople,
    totalResponses,
    distinctRespondedGuests,
    pendingGuests,
    pendingScopeNote,
    perEvent,
    isMultiEvent,
  };
}

/**
 * Pagination bar MUST remain visible whenever total > 0, even if the active status sub-tab
 * has 0 matching rows on the current page (e.g. Page 1 has only "declined" while viewing "attending").
 */
export function shouldShowRsvpPagination(rsvpsData: RsvpsResponse | null): boolean {
  return Boolean(rsvpsData && rsvpsData.total > 0);
}
