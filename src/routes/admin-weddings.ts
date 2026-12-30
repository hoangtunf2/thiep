import { Hono } from "hono";
import type { AppEnv } from "../worker";
import { assertWeddingMembership, requireAdminAuth } from "../auth/permissions";
import {
  MAX_AUDIO_UPLOAD_BYTES,
  MAX_MEDIA_UPLOAD_BYTES,
  createMediaAssetSchema,
  createWeddingEventSchema,
  createWeddingSchema,
  detectSafeAudioContentType,
  detectSafeImageContentType,
  sanitizePlainText,
  stripImageMetadata,
  updateWeddingExpirySchema,
  updateWeddingSchema,
} from "../security/validation";
import { runAtomicBatch } from "../db/transactions";
import { checkWeddingWritableState, recordAuditEvent } from "../db/queries";
import {
  buildValidatedWeddingSnapshot,
  computeWeddingLifecycle,
  publishWeddingRevision,
  safeParseJsonObject,
  updateWeddingExpiry,
  validateAndCanonicalizeVisualOverridesMedia,
} from "../domain/weddings/service";
import type {
  MediaAssetRow,
  PublicationRevisionRow,
  PublicInvitationDto,
  WeddingEventRow,
  WeddingRow,
} from "../db/types";

export function createAdminWeddingRoutes() {
  const router = new Hono<AppEnv>();
  router.use("*", requireAdminAuth);

  // List weddings accessible to the authenticated user (strictly tenant-scoped)
  router.get("/", async (c) => {
    const admin = c.get("adminUser");
    const rows = await c.env.DB.prepare(
      `SELECT w.*, m.role AS member_role
       FROM weddings w
       JOIN wedding_members m ON m.wedding_id = w.id
       WHERE m.user_id = ?
       ORDER BY w.created_at DESC`,
    )
      .bind(admin.id)
      .all<WeddingRow & { member_role: string }>();

    return c.json({
      weddings: rows.results.map((w) => ({
        id: w.id,
        studioId: w.studio_id,
        slug: w.slug,
        title: w.title,
        brideName: w.bride_name,
        groomName: w.groom_name,
        status: w.status,
        timezone: w.timezone,
        templateId: w.template_id,
        templateVersion: w.template_version,
        publishedRevisionId: w.published_revision_id,
        memberRole: w.member_role,
        ...computeWeddingLifecycle(w),
        createdAt: w.created_at,
        updatedAt: w.updated_at,
      })),
    });
  });

  // Create draft wedding
  router.post("/", async (c) => {
    const admin = c.get("adminUser");
    if (admin.role === "couple_viewer") {
      return c.json(
        { error: "FORBIDDEN", message: "Viewer role cannot create weddings" },
        403,
      );
    }

    const rawBody = await c.req.json().catch(() => null);
    const parsed = createWeddingSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: "VALIDATION_ERROR",
          message: "Invalid wedding payload",
          details: parsed.error.flatten(),
        },
        400,
      );
    }

    const existingSlug = await c.env.DB.prepare("SELECT id FROM weddings WHERE slug = ?")
      .bind(parsed.data.slug)
      .first<{ id: string }>();
    if (existingSlug) {
      return c.json(
        { error: "CONFLICT", message: "Wedding slug already exists" },
        409,
      );
    }

    const weddingId = `wed_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();

    await runAtomicBatch(c.env.DB, [
      c.env.DB.prepare(
        `INSERT INTO weddings (
          id, studio_id, slug, title, bride_name, groom_name, status, timezone,
          template_id, template_version, theme_json, draft_content_json, retention_days, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).bind(
        weddingId,
        parsed.data.studioId,
        parsed.data.slug,
        sanitizePlainText(parsed.data.title),
        sanitizePlainText(parsed.data.brideName),
        sanitizePlainText(parsed.data.groomName),
        parsed.data.timezone,
        parsed.data.templateId,
        parsed.data.templateVersion,
        JSON.stringify(parsed.data.theme),
        JSON.stringify(parsed.data.draftContent),
        parsed.data.retentionDays,
        nowIso,
        nowIso,
      ),
      c.env.DB.prepare(
        `INSERT INTO wedding_members (wedding_id, user_id, role, created_at)
         VALUES (?, ?, 'owner', ?)`,
      ).bind(weddingId, admin.id, nowIso),
    ]);

    await recordAuditEvent(c.env.DB, {
      actorId: admin.id,
      weddingId,
      eventType: "wedding.created",
      metadata: { status: "draft" },
    });

    return c.json(
      {
        wedding: {
          id: weddingId,
          slug: parsed.data.slug,
          title: sanitizePlainText(parsed.data.title),
          status: "draft",
          templateId: parsed.data.templateId,
          templateVersion: parsed.data.templateVersion,
          publishedRevisionId: null,
        },
      },
      201,
    );
  });

  // Get wedding detail (strict tenant check)
  router.get("/:id", async (c) => {
    const admin = c.get("adminUser");
    const weddingId = c.req.param("id");
    const membership = await assertWeddingMembership(c.env.DB, admin, weddingId);
    if (!membership) {
      return c.json(
        { error: "FORBIDDEN", message: "Access denied to this wedding" },
        403,
      );
    }

    const [wedding, eventsRes, mediaRes, revisionsRes] = await Promise.all([
      c.env.DB.prepare("SELECT * FROM weddings WHERE id = ?").bind(weddingId).first<WeddingRow>(),
      c.env.DB.prepare(
        "SELECT * FROM wedding_events WHERE wedding_id = ? ORDER BY sort_order ASC, created_at ASC",
      )
        .bind(weddingId)
        .all<WeddingEventRow>(),
      c.env.DB.prepare(
        "SELECT * FROM media_assets WHERE wedding_id = ? ORDER BY sort_order ASC, created_at ASC",
      )
        .bind(weddingId)
        .all<MediaAssetRow>(),
      c.env.DB.prepare(
        "SELECT id, revision_number, template_id, template_version, published_at FROM publication_revisions WHERE wedding_id = ? ORDER BY revision_number DESC LIMIT 10",
      )
        .bind(weddingId)
        .all<Pick<PublicationRevisionRow, "id" | "revision_number" | "template_id" | "template_version" | "published_at">>(),
    ]);

    if (!wedding) {
      return c.json({ error: "NOT_FOUND", message: "Wedding not found" }, 404);
    }

    return c.json({
      wedding: {
        id: wedding.id,
        studioId: wedding.studio_id,
        slug: wedding.slug,
        title: wedding.title,
        brideName: wedding.bride_name,
        groomName: wedding.groom_name,
        status: wedding.status,
        timezone: wedding.timezone,
        templateId: wedding.template_id,
        templateVersion: wedding.template_version,
        theme: safeParseJsonObject(wedding.theme_json),
        draftContent: safeParseJsonObject(wedding.draft_content_json),
        publishedRevisionId: wedding.published_revision_id,
        retentionDays: wedding.retention_days,
        ...computeWeddingLifecycle(wedding),
        createdAt: wedding.created_at,
        updatedAt: wedding.updated_at,
      },
      events: eventsRes.results,
      media: mediaRes.results,
      revisions: revisionsRes.results,
    });
  });

  // Patch wedding draft/config (keeps published_revision_id & tokens intact)
  router.patch("/:id", async (c) => {
    const admin = c.get("adminUser");
    const weddingId = c.req.param("id");
    const membership = await assertWeddingMembership(c.env.DB, admin, weddingId, [
      "owner",
      "editor",
    ]);
    if (!membership) {
      return c.json(
        { error: "FORBIDDEN", message: "Insufficient permission to modify this wedding" },
        403,
      );
    }

    const rawBody = await c.req.json().catch(() => null);
    const parsed = updateWeddingSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: "VALIDATION_ERROR",
          message: "Invalid wedding update payload",
          details: parsed.error.flatten(),
        },
        400,
      );
    }

    const existing = await c.env.DB.prepare("SELECT * FROM weddings WHERE id = ?")
      .bind(weddingId)
      .first<WeddingRow>();
    if (!existing) {
      return c.json({ error: "NOT_FOUND", message: "Wedding not found" }, 404);
    }
    if (existing.purged_at !== null) {
      return c.json(
        { error: "WEDDING_PURGED", message: "Purged wedding is terminal and cannot be modified or reopened" },
        410,
      );
    }

    const isArchiveOnlyPatch =
      parsed.data.status === "archived" &&
      parsed.data.title === undefined &&
      parsed.data.brideName === undefined &&
      parsed.data.groomName === undefined &&
      parsed.data.timezone === undefined &&
      parsed.data.templateId === undefined &&
      parsed.data.templateVersion === undefined &&
      parsed.data.theme === undefined &&
      parsed.data.draftContent === undefined &&
      parsed.data.retentionDays === undefined;

    if (
      existing.expires_at !== null &&
      Date.parse(existing.expires_at) <= Date.now() &&
      !isArchiveOnlyPatch
    ) {
      return c.json(
        { error: "WEDDING_EXPIRED", message: "Expired wedding cannot be edited or reopened" },
        410,
      );
    }

    let mergedTheme = parsed.data.theme
      ? { ...safeParseJsonObject(existing.theme_json), ...parsed.data.theme }
      : safeParseJsonObject(existing.theme_json);

    if (parsed.data.theme?.visualOverrides || parsed.data.theme?.optionalMusic) {
      const mediaCheck = await validateAndCanonicalizeVisualOverridesMedia(
        c.env.DB,
        weddingId,
        mergedTheme,
      );
      if (!mediaCheck.ok) {
        return c.json(
          { error: "VALIDATION_ERROR", message: mediaCheck.message },
          400,
        );
      }
      mergedTheme = mediaCheck.theme;
    }
    const mergedDraft = parsed.data.draftContent
      ? { ...safeParseJsonObject(existing.draft_content_json), ...parsed.data.draftContent }
      : safeParseJsonObject(existing.draft_content_json);

    const nowIso = new Date().toISOString();
    const expiryGuardSql = isArchiveOnlyPatch
      ? ""
      : " AND (expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))";

    const updateRes = await c.env.DB.prepare(
      `UPDATE weddings
       SET title = ?, bride_name = ?, groom_name = ?, timezone = ?,
           template_id = ?, template_version = ?, theme_json = ?,
           draft_content_json = ?, retention_days = ?, status = ?, updated_at = ?
       WHERE id = ? AND purged_at IS NULL${expiryGuardSql}`,
    )
      .bind(
        parsed.data.title !== undefined ? sanitizePlainText(parsed.data.title) : existing.title,
        parsed.data.brideName !== undefined
          ? sanitizePlainText(parsed.data.brideName)
          : existing.bride_name,
        parsed.data.groomName !== undefined
          ? sanitizePlainText(parsed.data.groomName)
          : existing.groom_name,
        parsed.data.timezone ?? existing.timezone,
        parsed.data.templateId ?? existing.template_id,
        parsed.data.templateVersion ?? existing.template_version,
        JSON.stringify(mergedTheme),
        JSON.stringify(mergedDraft),
        parsed.data.retentionDays ?? existing.retention_days,
        parsed.data.status ?? existing.status,
        nowIso,
        weddingId,
      )
      .run();

    if ((updateRes.meta.changes ?? 0) === 0) {
      const latest = await c.env.DB.prepare("SELECT purged_at FROM weddings WHERE id = ?")
        .bind(weddingId)
        .first<{ purged_at: string | null }>();
      if (!latest || latest.purged_at !== null) {
        return c.json(
          { error: "WEDDING_PURGED", message: "Purged wedding is terminal and cannot be modified or reopened" },
          410,
        );
      }
      return c.json(
        { error: "WEDDING_EXPIRED", message: "Expired wedding cannot be edited or reopened" },
        410,
      );
    }

    await recordAuditEvent(c.env.DB, {
      actorId: admin.id,
      weddingId,
      eventType: "wedding.updated",
      metadata: {
        templateId: parsed.data.templateId ?? existing.template_id,
        templateVersion: parsed.data.templateVersion ?? existing.template_version,
      },
    });

    const updated = await c.env.DB.prepare("SELECT * FROM weddings WHERE id = ?")
      .bind(weddingId)
      .first<WeddingRow>();

    return c.json({ wedding: updated }, 200);
  });

  // Create or upsert wedding event
  router.post("/:id/events", async (c) => {
    const admin = c.get("adminUser");
    const weddingId = c.req.param("id");
    const membership = await assertWeddingMembership(c.env.DB, admin, weddingId, [
      "owner",
      "editor",
    ]);
    if (!membership) {
      return c.json({ error: "FORBIDDEN", message: "Access denied" }, 403);
    }
    const writableState = await checkWeddingWritableState(c.env.DB, weddingId);
    if (writableState === "purged" || writableState === "expired") {
      return c.json(
        {
          error: writableState === "purged" ? "WEDDING_PURGED" : "WEDDING_EXPIRED",
          message: "Purged or expired wedding cannot be modified",
        },
        410,
      );
    }

    const rawBody = await c.req.json().catch(() => null);
    const parsed = createWeddingEventSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: "VALIDATION_ERROR",
          message: "Invalid wedding event payload",
          details: parsed.error.flatten(),
        },
        400,
      );
    }

    const existing = await c.env.DB.prepare(
      "SELECT id FROM wedding_events WHERE wedding_id = ? AND slug = ?",
    )
      .bind(weddingId, parsed.data.slug)
      .first<{ id: string }>();

    const eventId = existing?.id ?? `evt_${crypto.randomUUID()}`;
    let writeRes: D1Result;
    if (existing) {
      writeRes = await c.env.DB.prepare(
        `UPDATE wedding_events
         SET side = ?, title = ?, local_datetime = ?, timezone = ?,
             venue = ?, address = ?, maps_url = ?, lunar_date_display = ?, sort_order = ?
         WHERE id = ? AND wedding_id = ?
           AND EXISTS (
             SELECT 1 FROM weddings
             WHERE id = ?
               AND purged_at IS NULL
               AND (expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
           )`,
      )
        .bind(
          parsed.data.side,
          sanitizePlainText(parsed.data.title),
          parsed.data.localDatetime,
          parsed.data.timezone,
          sanitizePlainText(parsed.data.venue),
          sanitizePlainText(parsed.data.address),
          parsed.data.mapsUrl ?? null,
          parsed.data.lunarDateDisplay ? sanitizePlainText(parsed.data.lunarDateDisplay) : null,
          parsed.data.sortOrder,
          eventId,
          weddingId,
          weddingId,
        )
        .run();
    } else {
      writeRes = await c.env.DB.prepare(
        `INSERT INTO wedding_events (
          id, wedding_id, slug, side, title, local_datetime, timezone,
          venue, address, maps_url, lunar_date_display, sort_order
        )
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        WHERE EXISTS (
          SELECT 1 FROM weddings
          WHERE id = ?
            AND purged_at IS NULL
            AND (expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
        )`,
      )
        .bind(
          eventId,
          weddingId,
          parsed.data.slug,
          parsed.data.side,
          sanitizePlainText(parsed.data.title),
          parsed.data.localDatetime,
          parsed.data.timezone,
          sanitizePlainText(parsed.data.venue),
          sanitizePlainText(parsed.data.address),
          parsed.data.mapsUrl ?? null,
          parsed.data.lunarDateDisplay ? sanitizePlainText(parsed.data.lunarDateDisplay) : null,
          parsed.data.sortOrder,
          weddingId,
        )
        .run();
    }

    if ((writeRes.meta.changes ?? 0) === 0) {
      const latest = await c.env.DB.prepare("SELECT purged_at FROM weddings WHERE id = ?")
        .bind(weddingId)
        .first<{ purged_at: string | null }>();
      if (!latest || latest.purged_at !== null) {
        return c.json({ error: "WEDDING_PURGED", message: "Purged wedding cannot be modified" }, 410);
      }
      return c.json({ error: "WEDDING_EXPIRED", message: "Expired wedding cannot be modified" }, 410);
    }

    const saved = await c.env.DB.prepare(
      "SELECT * FROM wedding_events WHERE id = ? AND wedding_id = ?",
    )
      .bind(eventId, weddingId)
      .first<WeddingEventRow>();

    return c.json({ event: saved }, existing ? 200 : 201);
  });

  // Add media asset metadata
  router.post("/:id/media", async (c) => {
    const admin = c.get("adminUser");
    const weddingId = c.req.param("id");
    const membership = await assertWeddingMembership(c.env.DB, admin, weddingId, [
      "owner",
      "editor",
    ]);
    if (!membership) {
      return c.json({ error: "FORBIDDEN", message: "Access denied" }, 403);
    }
    const writableState = await checkWeddingWritableState(c.env.DB, weddingId);
    if (writableState === "purged" || writableState === "expired") {
      return c.json(
        {
          error: writableState === "purged" ? "WEDDING_PURGED" : "WEDDING_EXPIRED",
          message: "Purged or expired wedding cannot be modified",
        },
        410,
      );
    }

    const rawBody = await c.req.json().catch(() => null);
    const parsed = createMediaAssetSchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: "VALIDATION_ERROR",
          message: "Invalid media payload",
          details: parsed.error.flatten(),
        },
        400,
      );
    }

    const mediaId = `med_${crypto.randomUUID()}`;
    const mediaWrite = await c.env.DB.prepare(
      `INSERT INTO media_assets (id, wedding_id, object_key, url, width, height, alt, sort_order, visibility)
       SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
       WHERE EXISTS (
         SELECT 1 FROM weddings
         WHERE id = ?
           AND purged_at IS NULL
           AND (expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
       )
       ON CONFLICT(wedding_id, object_key) DO UPDATE SET
         url = excluded.url, width = excluded.width, height = excluded.height,
         alt = excluded.alt, sort_order = excluded.sort_order, visibility = excluded.visibility`,
    )
      .bind(
        mediaId,
        weddingId,
        parsed.data.objectKey,
        parsed.data.url,
        parsed.data.width ?? null,
        parsed.data.height ?? null,
        sanitizePlainText(parsed.data.alt),
        parsed.data.sortOrder,
        parsed.data.visibility,
        weddingId,
      )
      .run();

    if ((mediaWrite.meta.changes ?? 0) === 0) {
      const latest = await c.env.DB.prepare("SELECT purged_at FROM weddings WHERE id = ?")
        .bind(weddingId)
        .first<{ purged_at: string | null }>();
      if (!latest || latest.purged_at !== null) {
        return c.json({ error: "WEDDING_PURGED", message: "Purged wedding cannot be modified" }, 410);
      }
      return c.json({ error: "WEDDING_EXPIRED", message: "Expired wedding cannot be modified" }, 410);
    }

    const saved = await c.env.DB.prepare(
      "SELECT * FROM media_assets WHERE wedding_id = ? AND object_key = ?",
    )
      .bind(weddingId, parsed.data.objectKey)
      .first<MediaAssetRow>();

    return c.json({ media: saved }, 201);
  });

  // Upload real image file from studio computer into Free-Tier D1 blob storage (max 512 KB, JPEG/PNG/WebP magic-byte verified)
  router.post("/:id/media/upload", async (c) => {
    const admin = c.get("adminUser");
    const weddingId = c.req.param("id");
    const membership = await assertWeddingMembership(c.env.DB, admin, weddingId, [
      "owner",
      "editor",
    ]);
    if (!membership) {
      return c.json({ error: "FORBIDDEN", message: "Access denied" }, 403);
    }
    const writableState = await checkWeddingWritableState(c.env.DB, weddingId);
    if (writableState === "purged" || writableState === "expired") {
      return c.json(
        {
          error: writableState === "purged" ? "WEDDING_PURGED" : "WEDDING_EXPIRED",
          message: "Purged or expired wedding cannot be modified",
        },
        410,
      );
    }

    const existingCountRow = await c.env.DB.prepare(
      "SELECT COUNT(*) AS cnt FROM media_assets WHERE wedding_id = ? AND visibility = 'public'",
    )
      .bind(weddingId)
      .first<{ cnt: number }>();
    if ((existingCountRow?.cnt ?? 0) >= 30) {
      return c.json(
        { error: "VALIDATION_ERROR", message: "Maximum 30 public images per wedding reached" },
        400,
      );
    }

    const formData = await c.req.formData().catch(() => null);
    if (!formData) {
      return c.json({ error: "VALIDATION_ERROR", message: "Expected multipart/form-data upload" }, 400);
    }
    const fileEntry = formData.get("file");
    if (!(fileEntry instanceof File)) {
      return c.json({ error: "VALIDATION_ERROR", message: "Missing image file field" }, 400);
    }

    const rawBytes = new Uint8Array(await fileEntry.arrayBuffer());
    if (rawBytes.byteLength === 0 || rawBytes.byteLength > MAX_MEDIA_UPLOAD_BYTES) {
      return c.json(
        {
          error: "VALIDATION_ERROR",
          message: `Image size must be between 1 byte and ${Math.round(MAX_MEDIA_UPLOAD_BYTES / 1024)} KB`,
        },
        400,
      );
    }

    const detectedMime = detectSafeImageContentType(rawBytes);
    if (!detectedMime) {
      return c.json(
        {
          error: "VALIDATION_ERROR",
          message: "Unsupported or invalid image format. Only JPEG, PNG, and WebP are allowed.",
        },
        400,
      );
    }

    // Strip EXIF/GPS/XMP metadata server-side before saving to D1
    const cleanBytes = stripImageMetadata(rawBytes, detectedMime);

    const rawAlt = typeof formData.get("alt") === "string" ? String(formData.get("alt")) : "";
    const alt = sanitizePlainText(rawAlt || fileEntry.name || "Ảnh cưới").slice(0, 160) || "Ảnh cưới";
    const mediaId = `med_${crypto.randomUUID()}`;
    const objectKey = `upload-${mediaId}`;
    const origin = new URL(c.req.url).origin;
    const publicUrl = `${origin}/api/v1/public/media/${encodeURIComponent(weddingId)}/${encodeURIComponent(mediaId)}`;
    const nowIso = new Date().toISOString();
    const sortOrder = (existingCountRow?.cnt ?? 0) + 1;

    // Atomic insert enforces BOTH expiry/purge guard AND max-30 public media cap under concurrent uploads
    const batchRes = await runAtomicBatch(c.env.DB, [
      c.env.DB.prepare(
        `INSERT INTO media_assets (id, wedding_id, object_key, url, width, height, alt, sort_order, visibility)
         SELECT ?, ?, ?, ?, NULL, NULL, ?, ?, 'public'
         WHERE (SELECT COUNT(*) FROM media_assets WHERE wedding_id = ? AND visibility = 'public') < 30
           AND EXISTS (
             SELECT 1 FROM weddings
             WHERE id = ?
               AND purged_at IS NULL
               AND (expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
           )`,
      ).bind(mediaId, weddingId, objectKey, publicUrl, alt, sortOrder, weddingId, weddingId),
      c.env.DB.prepare(
        `INSERT INTO wedding_media_blobs (media_id, wedding_id, content_type, byte_size, data, created_at)
         SELECT ?, ?, ?, ?, ?, ?
         WHERE EXISTS (
           SELECT 1 FROM media_assets WHERE id = ? AND wedding_id = ?
         )`,
      ).bind(mediaId, weddingId, detectedMime, cleanBytes.byteLength, cleanBytes, nowIso, mediaId, weddingId),
    ]);

    if ((batchRes[0]?.meta.changes ?? 0) === 0) {
      const latestCount = await c.env.DB.prepare(
        "SELECT COUNT(*) AS cnt FROM media_assets WHERE wedding_id = ? AND visibility = 'public'",
      )
        .bind(weddingId)
        .first<{ cnt: number }>();
      if ((latestCount?.cnt ?? 0) >= 30) {
        return c.json(
          { error: "VALIDATION_ERROR", message: "Maximum 30 public images per wedding reached" },
          400,
        );
      }
      return c.json(
        { error: "WEDDING_EXPIRED", message: "Wedding expired or purged during upload" },
        410,
      );
    }

    const saved = await c.env.DB.prepare(
      "SELECT * FROM media_assets WHERE id = ? AND wedding_id = ?",
    )
      .bind(mediaId, weddingId)
      .first<MediaAssetRow>();

    return c.json({ media: saved, contentType: detectedMime, byteSize: cleanBytes.byteLength }, 201);
  });

  // Upload optional per-wedding authorized audio clip (MP3/M4A/OGG/WAV, max 1 MB, Free-Tier D1)
  router.post("/:id/audio/upload", async (c) => {
    const admin = c.get("adminUser");
    const weddingId = c.req.param("id");
    const membership = await assertWeddingMembership(c.env.DB, admin, weddingId, [
      "owner",
      "editor",
    ]);
    if (!membership) {
      return c.json({ error: "FORBIDDEN", message: "Access denied" }, 403);
    }
    const writableState = await checkWeddingWritableState(c.env.DB, weddingId);
    if (writableState === "purged" || writableState === "expired") {
      return c.json(
        {
          error: writableState === "purged" ? "WEDDING_PURGED" : "WEDDING_EXPIRED",
          message: "Purged or expired wedding cannot be modified",
        },
        410,
      );
    }

    const formData = await c.req.formData().catch(() => null);
    if (!formData) {
      return c.json({ error: "VALIDATION_ERROR", message: "Expected multipart/form-data upload" }, 400);
    }
    const fileEntry = formData.get("file");
    if (!(fileEntry instanceof File)) {
      return c.json({ error: "VALIDATION_ERROR", message: "Missing audio file field" }, 400);
    }

    const rawBytes = new Uint8Array(await fileEntry.arrayBuffer());
    if (rawBytes.byteLength === 0 || rawBytes.byteLength > MAX_AUDIO_UPLOAD_BYTES) {
      return c.json(
        {
          error: "VALIDATION_ERROR",
          message: `Audio size must be between 1 byte and ${Math.round(MAX_AUDIO_UPLOAD_BYTES / 1024)} KB`,
        },
        400,
      );
    }

    const detectedAudioMime = detectSafeAudioContentType(rawBytes);
    if (!detectedAudioMime) {
      return c.json(
        {
          error: "VALIDATION_ERROR",
          message: "Unsupported or invalid audio format. Only MP3, M4A, OGG, and WAV are allowed.",
        },
        400,
      );
    }

    const mediaId = `aud_${crypto.randomUUID()}`;
    const objectKey = `audio-${mediaId}`;
    const origin = new URL(c.req.url).origin;
    const publicUrl = `${origin}/api/v1/public/media/${encodeURIComponent(weddingId)}/${encodeURIComponent(mediaId)}`;
    const nowIso = new Date().toISOString();
    const label = sanitizePlainText(fileEntry.name || "Nhạc nền thiệp").slice(0, 120) || "Nhạc nền thiệp";

    const batchRes = await runAtomicBatch(c.env.DB, [
      c.env.DB.prepare(
        `INSERT INTO media_assets (id, wedding_id, object_key, url, width, height, alt, sort_order, visibility)
         SELECT ?, ?, ?, ?, NULL, NULL, ?, 999, 'public'
         WHERE EXISTS (
           SELECT 1 FROM weddings
           WHERE id = ?
             AND purged_at IS NULL
             AND (expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         )`,
      ).bind(mediaId, weddingId, objectKey, publicUrl, label, weddingId),
      c.env.DB.prepare(
        `INSERT INTO wedding_media_blobs (media_id, wedding_id, content_type, byte_size, data, created_at)
         SELECT ?, ?, ?, ?, ?, ?
         WHERE EXISTS (
           SELECT 1 FROM media_assets WHERE id = ? AND wedding_id = ?
         )`,
      ).bind(mediaId, weddingId, detectedAudioMime, rawBytes.byteLength, rawBytes, nowIso, mediaId, weddingId),
    ]);

    if ((batchRes[0]?.meta.changes ?? 0) === 0) {
      return c.json(
        { error: "WEDDING_EXPIRED", message: "Wedding expired or purged during audio upload" },
        410,
      );
    }

    const saved = await c.env.DB.prepare(
      "SELECT * FROM media_assets WHERE id = ? AND wedding_id = ?",
    )
      .bind(mediaId, weddingId)
      .first<MediaAssetRow>();

    return c.json({ media: saved, contentType: detectedAudioMime, byteSize: rawBytes.byteLength }, 201);
  });

  // Authenticated admin draft media blob preview (requires valid Bearer session + wedding membership)
  router.get("/:id/media/:mediaId/blob", async (c) => {
    const admin = c.get("adminUser");
    const weddingId = c.req.param("id");
    const mediaId = c.req.param("mediaId");
    const membership = await assertWeddingMembership(c.env.DB, admin, weddingId);
    if (!membership) {
      return c.json({ error: "FORBIDDEN", message: "Access denied" }, 403, {
        "Cache-Control": "private, no-store",
      });
    }

    const row = await c.env.DB.prepare(
      `SELECT b.content_type, b.data
       FROM wedding_media_blobs b
       JOIN weddings w ON w.id = b.wedding_id
       WHERE b.media_id = ?
         AND b.wedding_id = ?
         AND w.purged_at IS NULL`,
    )
      .bind(mediaId, weddingId)
      .first<{ content_type: string; data: ArrayBuffer | number[] }>();

    if (!row || !row.data) {
      return c.json({ error: "NOT_FOUND", message: "Media not found" }, 404, {
        "Cache-Control": "private, no-store",
      });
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
        "Cache-Control": "private, no-store",
      },
    });
  });

  // Authenticated admin draft preview (never uses real guest token)
  router.get("/:id/preview", async (c) => {
    const admin = c.get("adminUser");
    const weddingId = c.req.param("id");
    const membership = await assertWeddingMembership(c.env.DB, admin, weddingId);
    if (!membership) {
      return c.json({ error: "FORBIDDEN", message: "Access denied" }, 403);
    }

    const [wedding, eventsRes, mediaRes] = await Promise.all([
      c.env.DB.prepare("SELECT * FROM weddings WHERE id = ?").bind(weddingId).first<WeddingRow>(),
      c.env.DB.prepare(
        "SELECT * FROM wedding_events WHERE wedding_id = ? ORDER BY sort_order ASC, created_at ASC",
      )
        .bind(weddingId)
        .all<WeddingEventRow>(),
      c.env.DB.prepare(
        "SELECT * FROM media_assets WHERE wedding_id = ? ORDER BY sort_order ASC, created_at ASC",
      )
        .bind(weddingId)
        .all<MediaAssetRow>(),
    ]);

    if (!wedding) {
      return c.json({ error: "NOT_FOUND", message: "Wedding not found" }, 404);
    }

    const snapshot = buildValidatedWeddingSnapshot(wedding, eventsRes.results, mediaRes.results);
    const previewDto: PublicInvitationDto = {
      apiVersion: "1",
      wedding: {
        title: snapshot.title,
        template: snapshot.template,
        theme: snapshot.theme,
        couple: snapshot.couple,
        ...(snapshot.story ? { story: snapshot.story } : {}),
        events: snapshot.events,
        images: snapshot.images,
      },
      guest: {
        displayName: "Khách Xem Trước (Preview)",
        salutation: "Thân mời",
        partySizeLimit: 2,
        rsvps: [],
      },
      capabilities: {
        rsvp: true,
        wishes: true,
        publicGuestbook: snapshot.publicGuestbook,
      },
    };

    return c.json({ preview: previewDto, weddingStatus: wedding.status }, 200);
  });

  // Extend or adjust active wedding expiry (owner/editor only, before expiration, optimistic concurrency)
  router.patch("/:id/expiry", async (c) => {
    const admin = c.get("adminUser");
    const weddingId = c.req.param("id");
    const membership = await assertWeddingMembership(c.env.DB, admin, weddingId, [
      "owner",
      "editor",
    ]);
    if (!membership) {
      return c.json(
        { error: "FORBIDDEN", message: "Only wedding owner or editor can update expiry" },
        403,
      );
    }

    const rawBody = await c.req.json().catch(() => null);
    const parsed = updateWeddingExpirySchema.safeParse(rawBody);
    if (!parsed.success) {
      return c.json(
        {
          error: "VALIDATION_ERROR",
          message: "Invalid expiry update payload",
          details: parsed.error.flatten(),
        },
        400,
      );
    }

    const result = await updateWeddingExpiry(c.env.DB, weddingId, admin.id, parsed.data);
    if (!result.ok) {
      return c.json({ error: result.error, message: result.message }, result.status);
    }

    return c.json(
      {
        weddingId: result.weddingId,
        oldExpiresAt: result.oldExpiresAt,
        expiresAt: result.expiresAt,
        expiryVersion: result.expiryVersion,
      },
      200,
    );
  });

  // Publish immutable revision snapshot
  router.post("/:id/publish", async (c) => {
    const admin = c.get("adminUser");
    const weddingId = c.req.param("id");
    const membership = await assertWeddingMembership(c.env.DB, admin, weddingId, [
      "owner",
      "editor",
    ]);
    if (!membership) {
      return c.json({ error: "FORBIDDEN", message: "Access denied" }, 403);
    }
    const writableState = await checkWeddingWritableState(c.env.DB, weddingId);
    if (writableState === "purged" || writableState === "expired") {
      return c.json(
        {
          error: writableState === "purged" ? "WEDDING_PURGED" : "WEDDING_EXPIRED",
          message: "Purged or expired wedding cannot be republished",
        },
        410,
      );
    }

    const result = await publishWeddingRevision(c.env.DB, weddingId, admin.id);
    if (!result.ok) {
      const status = result.status ?? 400;
      const errCode =
        result.errorCode ??
        (status === 410 ? "WEDDING_PURGED" : status === 404 ? "NOT_FOUND" : "VALIDATION_ERROR");
      return c.json(
        {
          error: errCode,
          message: result.error,
          ...(result.validationErrors ? { details: { validationErrors: result.validationErrors } } : {}),
        },
        status,
      );
    }

    return c.json(
      {
        revision: {
          id: result.revision.id,
          revisionNumber: result.revision.revision_number,
          templateId: result.revision.template_id,
          templateVersion: result.revision.template_version,
          publishedAt: result.revision.published_at,
        },
        firstPublishedAt: result.firstPublishedAt,
        expiresAt: result.expiresAt,
      },
      200,
    );
  });

  return router;
}
