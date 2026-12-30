export type MediaHydrationStatus = "loading" | "loaded" | "error";

export interface MediaHydrationEntry {
  status: MediaHydrationStatus;
  objectUrl?: string;
}

/**
 * Deduplicated, loop-free authenticated media blob hydrator scoped by (sessionGen, weddingId, mediaId).
 * - Guarantees at most 1 automatic fetch per mediaId per wedding/session (never loops on 401/404/offline).
 * - Records error state explicitly; only manual retry clears error state.
 * - Revokes ObjectURLs cleanly on reset / wedding switch / logout.
 */
export class MediaBlobHydrator {
  private readonly entries = new Map<string, MediaHydrationEntry>();
  private readonly urlByMediaId = new Map<string, string>();
  private generation = 0;

  private makeKey(sessionGen: number, weddingId: string, mediaId: string): string {
    return `${sessionGen}:${weddingId}:${mediaId}`;
  }

  getObjectUrlMap(): ReadonlyMap<string, string> {
    return this.urlByMediaId;
  }

  getStatus(sessionGen: number, weddingId: string, mediaId: string): MediaHydrationStatus | null {
    return this.entries.get(this.makeKey(sessionGen, weddingId, mediaId))?.status ?? null;
  }

  hasAnyError(sessionGen: number, weddingId: string): boolean {
    const prefix = `${sessionGen}:${weddingId}:`;
    for (const [k, v] of this.entries.entries()) {
      if (k.startsWith(prefix) && v.status === "error") return true;
    }
    return false;
  }

  /**
   * Clears error markers for a wedding so the user can trigger a single manual retry.
   */
  clearErrorsForWedding(sessionGen: number, weddingId: string): void {
    const prefix = `${sessionGen}:${weddingId}:`;
    for (const [k, v] of this.entries.entries()) {
      if (k.startsWith(prefix) && v.status === "error") {
        this.entries.delete(k);
      }
    }
  }

  /**
   * Invalidates all in-flight hydrations and revokes all ObjectURLs (called on wedding switch or logout).
   */
  reset(revokeUrl: (url: string) => void = (u) => URL.revokeObjectURL(u)): void {
    this.generation += 1;
    for (const url of this.urlByMediaId.values()) {
      try {
        revokeUrl(url);
      } catch {}
    }
    this.urlByMediaId.clear();
    this.entries.clear();
  }

  /**
   * Hydrates only unattempted media IDs; skips any already loading, loaded, or errored media IDs.
   * Returns true if at least one entry changed state (caller should re-render only when true).
   */
  async hydrate(params: {
    sessionGen: number;
    weddingId: string;
    mediaIds: readonly string[];
    fetchBlob: (weddingId: string, mediaId: string) => Promise<Blob>;
    isStillActive: () => boolean;
    createObjectUrl?: (blob: Blob) => string;
    revokeObjectUrl?: (url: string) => void;
    onStateChanged?: () => void;
  }): Promise<boolean> {
    const {
      sessionGen,
      weddingId,
      mediaIds,
      fetchBlob,
      isStillActive,
      createObjectUrl = (b) => URL.createObjectURL(b),
      revokeObjectUrl = (u) => URL.revokeObjectURL(u),
      onStateChanged,
    } = params;

    const toFetch: string[] = [];
    for (const mediaId of mediaIds) {
      const key = this.makeKey(sessionGen, weddingId, mediaId);
      if (this.entries.has(key)) continue; // Dedupe: already loading, loaded, or failed!
      this.entries.set(key, { status: "loading" });
      toFetch.push(mediaId);
    }

    if (toFetch.length === 0) return false;

    const startGen = this.generation;
    let changed = false;

    await Promise.all(
      toFetch.map(async (mediaId) => {
        const key = this.makeKey(sessionGen, weddingId, mediaId);
        try {
          const blob = await fetchBlob(weddingId, mediaId);
          if (startGen !== this.generation || !isStillActive()) {
            return;
          }
          const prev = this.urlByMediaId.get(mediaId);
          if (prev) {
            try {
              revokeObjectUrl(prev);
            } catch {}
          }
          const objUrl = createObjectUrl(blob);
          this.urlByMediaId.set(mediaId, objUrl);
          this.entries.set(key, { status: "loaded", objectUrl: objUrl });
          changed = true;
        } catch {
          if (startGen !== this.generation || !isStillActive()) {
            return;
          }
          this.entries.set(key, { status: "error" });
          changed = true;
        }
      }),
    );

    if (changed && startGen === this.generation && isStillActive()) {
      onStateChanged?.();
    }
    return changed;
  }
}
