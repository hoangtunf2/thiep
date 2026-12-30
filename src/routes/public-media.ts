import { Hono } from "hono";
import type { AppEnv } from "../worker";

/**
 * Public read-only media blob serving for studio-uploaded wedding photos.
 * Enforces strict tenant/wedding scoping, public visibility, and 15-day expiry/purge fail-closed check.
 */
export function createPublicMediaRoutes() {
  const router = new Hono<AppEnv>();

  router.get("/:weddingId/:mediaId", async (c) => {
    const weddingId = c.req.param("weddingId");
    const mediaId = c.req.param("mediaId");

    const row = await c.env.DB.prepare(
      `SELECT b.content_type, b.data
       FROM wedding_media_blobs b
       JOIN media_assets m ON m.id = b.media_id AND m.wedding_id = b.wedding_id
       JOIN weddings w ON w.id = b.wedding_id
       WHERE b.media_id = ?
         AND b.wedding_id = ?
         AND m.visibility = 'public'
         AND w.purged_at IS NULL
         AND (w.expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', w.expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`,
    )
      .bind(mediaId, weddingId)
      .first<{ content_type: string; data: ArrayBuffer | number[] }>();

    if (!row || !row.data) {
      return c.json({ error: "NOT_FOUND", message: "Media not available" }, 404);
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
        "Cache-Control": "public, max-age=300",
      },
    });
  });

  return router;
}
