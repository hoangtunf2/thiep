import { Hono } from "hono";
import type { AppEnv } from "../worker";

/**
 * Checks whether a mediaId is explicitly part of the currently published snapshot
 * (either in snapshot.media or in snapshot.theme.visualOverrides.imageSlots).
 * Unpublished draft images MUST NOT be served on the public endpoint.
 */
function isMediaInPublishedSnapshot(snapshotJson: string, mediaId: string): boolean {
  try {
    const snap = JSON.parse(snapshotJson) as {
      images?: Array<{ id?: string; url?: string }>;
      media?: Array<{ id?: string; url?: string }>;
      theme?: {
        visualOverrides?: {
          imageSlots?: Record<string, { mode?: string; mediaId?: string; url?: string }>;
        };
        optionalMusic?: { enabled?: boolean; mediaId?: string; url?: string };
      };
    };
    const encodedId = encodeURIComponent(mediaId);
    const matchesIdOrUrl = (id?: string, url?: string): boolean =>
      id === mediaId ||
      (typeof url === "string" && (url.endsWith(`/${mediaId}`) || url.endsWith(`/${encodedId}`)));

    const imgList = Array.isArray(snap.images)
      ? snap.images
      : Array.isArray(snap.media)
        ? snap.media
        : [];
    for (const m of imgList) {
      if (matchesIdOrUrl(m?.id, m?.url)) return true;
    }
    const slots = snap.theme?.visualOverrides?.imageSlots;
    if (slots && typeof slots === "object") {
      for (const ov of Object.values(slots)) {
        if (ov && ov.mode !== "cleared" && matchesIdOrUrl(ov.mediaId, ov.url)) {
          return true;
        }
      }
    }
    const optMusic = snap.theme?.optionalMusic;
    if (optMusic && optMusic.enabled === true && matchesIdOrUrl(optMusic.mediaId, optMusic.url)) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

/**
 * Public read-only media blob serving for studio-uploaded wedding photos.
 * Strict fail-closed policy:
 * - Wedding MUST be published (not draft/archived), NOT purged, and NOT expired (expires_at IS NOT NULL AND > now).
 * - Media MUST be public AND referenced in the active published snapshot (blocks unpublished draft images).
 * - Cache-Control: no-store so expiry/revocation takes effect immediately without stale CDN/browser cache.
 */
export function createPublicMediaRoutes() {
  const router = new Hono<AppEnv>();

  router.get("/:weddingId/:mediaId", async (c) => {
    const weddingId = c.req.param("weddingId");
    const mediaId = c.req.param("mediaId");

    const row = await c.env.DB.prepare(
      `SELECT b.content_type, b.data, r.validated_content_json
       FROM wedding_media_blobs b
       JOIN media_assets m ON m.id = b.media_id AND m.wedding_id = b.wedding_id
       JOIN weddings w ON w.id = b.wedding_id
       JOIN publication_revisions r ON r.id = w.published_revision_id AND r.wedding_id = w.id
       WHERE b.media_id = ?
         AND b.wedding_id = ?
         AND m.visibility = 'public'
         AND w.status = 'published'
         AND w.purged_at IS NULL
         AND w.expires_at IS NOT NULL
         AND strftime('%Y-%m-%dT%H:%M:%fZ', w.expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`,
    )
      .bind(mediaId, weddingId)
      .first<{ content_type: string; data: ArrayBuffer | number[]; validated_content_json: string }>();

    if (!row || !row.data || !isMediaInPublishedSnapshot(row.validated_content_json, mediaId)) {
      return c.json(
        { error: "NOT_FOUND", message: "Media not available" },
        404,
        { "Cache-Control": "no-store" },
      );
    }

    const bytes =
      row.data instanceof ArrayBuffer
        ? new Uint8Array(row.data)
        : new Uint8Array(row.data);

    return new Response(bytes, {
      status: 200,
      headers: {
        "Content-Type": row.content_type,
        "X-Content-Type-Options": "nosniff",
        "X-Robots-Tag": "noindex, nofollow",
        "Referrer-Policy": "no-referrer",
        "Cache-Control": "no-store",
      },
    });
  });

  return router;
}
