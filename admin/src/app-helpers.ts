import type { WeddingListItem } from "./types";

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
