import type {
  MediaAssetRow,
  PublicationRevisionRow,
  PublicInvitationDto,
  WeddingEventRow,
  WeddingRow,
} from "../../db/types";
import { recordAuditEvent } from "../../db/queries";
import { runAtomicBatch } from "../../db/transactions";
import { isSafeAssetUrl, isSafeHttpUrl, sanitizePlainText } from "../../security/validation";
import {
  isValidIanaTimezone,
  isValidLocalDatetime,
  validatePublicInvitationDtoContract,
} from "../../security/contract-validator";

export interface PublishedWeddingContent {
  title: string;
  template: {
    id: string;
    version: string;
  };
  theme: Record<string, unknown>;
  couple: {
    bride: string;
    groom: string;
    brideParents?: string;
    groomParents?: string;
  };
  story?: string;
  events: Array<{
    id: string;
    side: "groom" | "bride" | "both";
    title: string;
    localDatetime: string;
    timezone: string;
    venue: string;
    address?: string;
    mapsUrl?: string;
    lunarDateDisplay?: string;
  }>;
  images: Array<{
    url: string;
    alt: string;
    width?: number;
    height?: number;
  }>;
  publicGuestbook: boolean;
}

/**
 * Validates and canonicalizes `theme.visualOverrides.imageSlots` against THIS wedding's
 * public `media_assets` (Dot E1 R1 P1 fix).
 * - Rejects private media, media belonging to another wedding/studio, or arbitrary URLs not in media_assets.
 * - Preserves `mode: "cleared"` and crop-only (`mode: "unset"` / no mediaId & no url) cleanly.
 */
export async function validateAndCanonicalizeVisualOverridesMedia(
  db: D1Database,
  weddingId: string,
  theme: Record<string, unknown>,
): Promise<{ ok: true; theme: Record<string, unknown> } | { ok: false; message: string }> {
  const vo = theme.visualOverrides as Record<string, unknown> | undefined;
  const optMusic = theme.optionalMusic as Record<string, unknown> | undefined;
  const hasImageSlots = Boolean(vo && typeof vo === "object" && vo.imageSlots && typeof vo.imageSlots === "object");
  const hasOptMusic = Boolean(optMusic && typeof optMusic === "object");
  if (!hasImageSlots && !hasOptMusic) {
    return { ok: true, theme };
  }

  const publicMediaRes = await db
    .prepare(
      `SELECT id, object_key, url, alt FROM media_assets
       WHERE wedding_id = ? AND visibility = 'public'`,
    )
    .bind(weddingId)
    .all<{ id: string; object_key: string; url: string; alt: string }>();

  const imageMedia = publicMediaRes.results.filter((m) => !m.object_key.startsWith("audio-"));
  const audioMedia = publicMediaRes.results.filter((m) => m.object_key.startsWith("audio-"));
  const byId = new Map(imageMedia.map((m) => [m.id, m]));
  const byUrl = new Map(imageMedia.map((m) => [m.url, m]));
  const audioById = new Map(audioMedia.map((m) => [m.id, m]));
  const audioByUrl = new Map(audioMedia.map((m) => [m.url, m]));

  const nextTheme: Record<string, unknown> = { ...theme };

  if (hasImageSlots && vo) {
    const nextImageSlots: Record<string, Record<string, unknown>> = {};
    for (const [slotKey, rawSlot] of Object.entries(
      vo.imageSlots as Record<string, Record<string, unknown>>,
    )) {
      if (!rawSlot || typeof rawSlot !== "object") continue;

      const mode = rawSlot.mode as "unset" | "selected" | "cleared" | undefined;
      const rawMediaId = typeof rawSlot.mediaId === "string" ? rawSlot.mediaId.trim() : "";
      const rawUrl = typeof rawSlot.url === "string" ? rawSlot.url.trim() : "";

      if (mode === "cleared" || (mode === undefined && rawSlot.url === "")) {
        nextImageSlots[slotKey] = { mode: "cleared" };
        continue;
      }

      if ((mode === "unset" || mode === undefined) && !rawMediaId && !rawUrl) {
        const cropOnly: Record<string, unknown> = { mode: "unset" };
        if (typeof rawSlot.posX === "number") cropOnly.posX = rawSlot.posX;
        if (typeof rawSlot.posY === "number") cropOnly.posY = rawSlot.posY;
        if (typeof rawSlot.zoom === "number") cropOnly.zoom = rawSlot.zoom;
        if (typeof rawSlot.rotate === "number") cropOnly.rotate = rawSlot.rotate;
        nextImageSlots[slotKey] = cropOnly;
        continue;
      }

      let matched: { id: string; url: string; alt: string } | undefined;
      if (rawMediaId) {
        matched = byId.get(rawMediaId);
        if (!matched) {
          return {
            ok: false,
            message: `Image slot "${slotKey}" references mediaId "${rawMediaId}" that is not a public media asset of this wedding`,
          };
        }
        if (rawUrl && rawUrl !== matched.url) {
          return {
            ok: false,
            message: `Image slot "${slotKey}" url does not match mediaId "${rawMediaId}"`,
          };
        }
      } else if (rawUrl) {
        matched = byUrl.get(rawUrl);
        if (!matched) {
          return {
            ok: false,
            message: `Image slot "${slotKey}" URL is not registered as a public media asset of this wedding`,
          };
        }
      } else {
        return {
          ok: false,
          message: `Image slot "${slotKey}" with mode "selected" requires a valid wedding mediaId or registered url`,
        };
      }

      const canonical: Record<string, unknown> = {
        mode: "selected",
        mediaId: matched.id,
        url: matched.url,
        alt: sanitizePlainText(typeof rawSlot.alt === "string" && rawSlot.alt.trim() ? rawSlot.alt : matched.alt),
      };
      if (typeof rawSlot.posX === "number") canonical.posX = rawSlot.posX;
      if (typeof rawSlot.posY === "number") canonical.posY = rawSlot.posY;
      if (typeof rawSlot.zoom === "number") canonical.zoom = rawSlot.zoom;
      if (typeof rawSlot.rotate === "number") canonical.rotate = rawSlot.rotate;
      nextImageSlots[slotKey] = canonical;
    }
    nextTheme.visualOverrides = { ...vo, imageSlots: nextImageSlots };
  }

  if (hasOptMusic && optMusic) {
    if (optMusic.enabled !== true) {
      nextTheme.optionalMusic = { enabled: false };
    } else {
      const mId = typeof optMusic.mediaId === "string" ? optMusic.mediaId.trim() : "";
      const mUrl = typeof optMusic.url === "string" ? optMusic.url.trim() : "";
      const matchedAudio = (mId ? audioById.get(mId) : undefined) ?? (mUrl ? audioByUrl.get(mUrl) : undefined);
      if (!matchedAudio) {
        return {
          ok: false,
          message: "optionalMusic must reference an authorized audio file uploaded to this wedding",
        };
      }
      if (mUrl && mUrl !== matchedAudio.url) {
        return { ok: false, message: "optionalMusic url does not match mediaId" };
      }
      nextTheme.optionalMusic = {
        enabled: true,
        mediaId: matchedAudio.id,
        url: matchedAudio.url,
        durationSeconds:
          typeof optMusic.durationSeconds === "number"
            ? Math.min(25, Math.max(5, optMusic.durationSeconds))
            : 20,
      };
    }
  }

  return { ok: true, theme: nextTheme };
}

export function buildValidatedWeddingSnapshot(
  wedding: WeddingRow,
  events: WeddingEventRow[],
  media: MediaAssetRow[],
): PublishedWeddingContent {
  const theme = safeParseJsonObject(wedding.theme_json);
  const publicMedia = media.filter((m) => m.visibility === "public");
  const publicById = new Map(publicMedia.map((m) => [m.id, m]));
  const publicByUrl = new Map(publicMedia.map((m) => [m.url, m]));

  // Sanitize text slots AND enforce strict wedding-public-media membership on imageSlots before immutable publish
  if (theme.visualOverrides && typeof theme.visualOverrides === "object") {
    const vo = theme.visualOverrides as Record<string, unknown>;
    if (vo.textSlots && typeof vo.textSlots === "object") {
      for (const slot of Object.values(vo.textSlots as Record<string, Record<string, unknown>>)) {
        if (slot && typeof slot.customText === "string") {
          slot.customText = sanitizePlainText(slot.customText);
        }
      }
    }
    if (vo.imageSlots && typeof vo.imageSlots === "object") {
      const sanitizedSlots: Record<string, Record<string, unknown>> = {};
      for (const [k, slot] of Object.entries(
        vo.imageSlots as Record<string, Record<string, unknown>>,
      )) {
        if (!slot || typeof slot !== "object") continue;
        const mode = slot.mode as "unset" | "selected" | "cleared" | undefined;
        if (mode === "cleared" || (mode === undefined && slot.url === "")) {
          sanitizedSlots[k] = { mode: "cleared" };
          continue;
        }
        const mediaId = typeof slot.mediaId === "string" ? slot.mediaId : "";
        const url = typeof slot.url === "string" ? slot.url : "";
        if (!mediaId && !url) {
          const cropOnly: Record<string, unknown> = { mode: "unset" };
          if (typeof slot.posX === "number") cropOnly.posX = slot.posX;
          if (typeof slot.posY === "number") cropOnly.posY = slot.posY;
          if (typeof slot.zoom === "number") cropOnly.zoom = slot.zoom;
          if (typeof slot.rotate === "number") cropOnly.rotate = slot.rotate;
          sanitizedSlots[k] = cropOnly;
          continue;
        }
        const matched = (mediaId ? publicById.get(mediaId) : undefined) ?? (url ? publicByUrl.get(url) : undefined);
        if (!matched) {
          // Drop any stale/deleted/private/foreign image from published snapshot defensively!
          continue;
        }
        const cleanSlot: Record<string, unknown> = {
          mode: "selected",
          mediaId: matched.id,
          url: matched.url,
          alt: sanitizePlainText(typeof slot.alt === "string" && slot.alt.trim() ? slot.alt : matched.alt),
        };
        if (typeof slot.posX === "number") cleanSlot.posX = slot.posX;
        if (typeof slot.posY === "number") cleanSlot.posY = slot.posY;
        if (typeof slot.zoom === "number") cleanSlot.zoom = slot.zoom;
        if (typeof slot.rotate === "number") cleanSlot.rotate = slot.rotate;
        sanitizedSlots[k] = cleanSlot;
      }
      vo.imageSlots = sanitizedSlots;
    }
  }
  // Canonicalize/filter optionalMusic strictly against THIS wedding's public audio-* assets
  if (theme.optionalMusic && typeof theme.optionalMusic === "object") {
    const om = theme.optionalMusic as Record<string, unknown>;
    const publicAudio = media.filter((m) => m.visibility === "public" && m.object_key.startsWith("audio-"));
    const audioById = new Map(publicAudio.map((m) => [m.id, m]));
    const audioByUrl = new Map(publicAudio.map((m) => [m.url, m]));
    if (om.enabled === true) {
      const mId = typeof om.mediaId === "string" ? om.mediaId : "";
      const mUrl = typeof om.url === "string" ? om.url : "";
      const matched = (mId ? audioById.get(mId) : undefined) ?? (mUrl ? audioByUrl.get(mUrl) : undefined);
      if (matched) {
        theme.optionalMusic = {
          enabled: true,
          mediaId: matched.id,
          url: matched.url,
          durationSeconds:
            typeof om.durationSeconds === "number" ? Math.min(25, Math.max(5, om.durationSeconds)) : 20,
        };
      } else {
        theme.optionalMusic = { enabled: false };
      }
    } else {
      theme.optionalMusic = { enabled: false };
    }
  }
  const draft = safeParseJsonObject(wedding.draft_content_json);

  const couple: PublishedWeddingContent["couple"] = {
    bride: sanitizePlainText(wedding.bride_name),
    groom: sanitizePlainText(wedding.groom_name),
  };
  if (typeof draft.brideParents === "string" && sanitizePlainText(draft.brideParents)) {
    couple.brideParents = sanitizePlainText(draft.brideParents);
  }
  if (typeof draft.groomParents === "string" && sanitizePlainText(draft.groomParents)) {
    couple.groomParents = sanitizePlainText(draft.groomParents);
  }

  const snapshot: PublishedWeddingContent = {
    title: sanitizePlainText(wedding.title),
    template: {
      id: wedding.template_id,
      version: wedding.template_version,
    },
    theme,
    couple,
    events: events.map((evt) => {
      const dto: PublishedWeddingContent["events"][number] = {
        id: evt.id,
        side: evt.side,
        title: sanitizePlainText(evt.title),
        localDatetime: evt.local_datetime,
        timezone: evt.timezone,
        venue: sanitizePlainText(evt.venue),
      };
      const cleanAddress = sanitizePlainText(evt.address);
      if (cleanAddress) dto.address = cleanAddress;
      if (evt.maps_url) dto.mapsUrl = evt.maps_url;
      if (evt.lunar_date_display) {
        const cleanLunar = sanitizePlainText(evt.lunar_date_display);
        if (cleanLunar) dto.lunarDateDisplay = cleanLunar;
      }
      return dto;
    }),
    images: media
      .filter((m) => m.visibility === "public" && !m.object_key.startsWith("audio-"))
      .map((m) => {
        const img: PublishedWeddingContent["images"][number] = {
          url: m.url,
          alt: sanitizePlainText(m.alt),
        };
        if (m.width) img.width = m.width;
        if (m.height) img.height = m.height;
        return img;
      }),
    publicGuestbook: Boolean(draft.publicGuestbook === true),
  };

  if (typeof draft.story === "string" && sanitizePlainText(draft.story)) {
    snapshot.story = sanitizePlainText(draft.story);
  }

  return snapshot;
}

export function validatePublishSnapshot(snapshot: PublishedWeddingContent): string[] {
  const errors: string[] = [];

  if (!snapshot.title) errors.push("wedding.title cannot be empty after sanitization");
  if (!snapshot.couple.bride) errors.push("wedding.couple.bride cannot be empty after sanitization");
  if (!snapshot.couple.groom) errors.push("wedding.couple.groom cannot be empty after sanitization");

  if (snapshot.events.length < 1) {
    errors.push("Wedding must have at least 1 event before publishing");
  }
  if (snapshot.events.length > 10) {
    errors.push(`Wedding has ${snapshot.events.length} events; maximum allowed is 10`);
  }
  if (snapshot.images.length > 30) {
    errors.push(`Wedding has ${snapshot.images.length} public images; maximum allowed is 30`);
  }

  for (let i = 0; i < snapshot.events.length; i++) {
    const evt = snapshot.events[i]!;
    if (!evt.title) errors.push(`events[${i}].title cannot be empty after sanitization`);
    if (!evt.venue) errors.push(`events[${i}].venue cannot be empty after sanitization`);
    if (!isValidLocalDatetime(evt.localDatetime)) {
      errors.push(`events[${i}].localDatetime "${evt.localDatetime}" is not a valid calendar datetime`);
    }
    if (!isValidIanaTimezone(evt.timezone)) {
      errors.push(`events[${i}].timezone "${evt.timezone}" is not a valid IANA timezone`);
    }
    if (evt.mapsUrl && !isSafeHttpUrl(evt.mapsUrl)) {
      errors.push(`events[${i}].mapsUrl must be a safe http(s) URL`);
    }
  }

  for (let i = 0; i < snapshot.images.length; i++) {
    const img = snapshot.images[i]!;
    if (!isSafeAssetUrl(img.url)) {
      errors.push(`images[${i}].url is not a safe relative or http(s) asset URL`);
    }
  }

  // Validate full candidate DTO directly against invitation.schema.json
  const candidateDto: PublicInvitationDto = {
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
      displayName: "Contract Validation Guest",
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

  errors.push(...validatePublicInvitationDtoContract(candidateDto));
  return errors;
}

export function safeParseJsonObject(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

export const DEFAULT_WEDDING_EXPIRY_HOURS = 15 * 24; // 15 days = 360 hours
const EXPIRING_SOON_THRESHOLD_SECONDS = 3 * 24 * 3600; // 3 days
const MAX_EXPIRY_FUTURE_MS = 5 * 365 * 24 * 3600 * 1000;

export type WeddingLifecycleState =
  | "draft"
  | "active"
  | "expiring_soon"
  | "expired_pending_cleanup"
  | "purged"
  | "archived";

export function computeWeddingLifecycle(
  w: Pick<
    WeddingRow,
    "status" | "first_published_at" | "expires_at" | "expiry_version" | "purged_at"
  > & { full_purged_at?: string | null },
  nowMs = Date.now(),
): {
  firstPublishedAt: string | null;
  expiresAt: string | null;
  expiryVersion: number;
  purgedAt: string | null;
  fullPurgedAt: string | null;
  remainingSeconds: number | null;
  lifecycleState: WeddingLifecycleState;
} {
  const fullPurgedAt = w.full_purged_at ?? null;
  if (w.purged_at !== null || fullPurgedAt !== null) {
    return {
      firstPublishedAt: w.first_published_at,
      expiresAt: w.expires_at,
      expiryVersion: w.expiry_version,
      purgedAt: w.purged_at ?? fullPurgedAt,
      fullPurgedAt,
      remainingSeconds: 0,
      lifecycleState: "purged",
    };
  }
  if (w.status === "archived") {
    return {
      firstPublishedAt: w.first_published_at,
      expiresAt: w.expires_at,
      expiryVersion: w.expiry_version,
      purgedAt: null,
      fullPurgedAt: null,
      remainingSeconds: 0,
      lifecycleState: "archived",
    };
  }
  if (!w.first_published_at || !w.expires_at) {
    return {
      firstPublishedAt: w.first_published_at,
      expiresAt: w.expires_at,
      expiryVersion: w.expiry_version,
      purgedAt: null,
      fullPurgedAt: null,
      remainingSeconds: null,
      lifecycleState: "draft",
    };
  }
  const expMs = Date.parse(w.expires_at);
  const diffSec = Math.floor((expMs - nowMs) / 1000);
  if (diffSec <= 0) {
    return {
      firstPublishedAt: w.first_published_at,
      expiresAt: w.expires_at,
      expiryVersion: w.expiry_version,
      purgedAt: null,
      fullPurgedAt: null,
      remainingSeconds: 0,
      lifecycleState: "expired_pending_cleanup",
    };
  }
  return {
    firstPublishedAt: w.first_published_at,
    expiresAt: w.expires_at,
    expiryVersion: w.expiry_version,
    purgedAt: null,
    fullPurgedAt: null,
    remainingSeconds: diffSec,
    lifecycleState:
      diffSec <= EXPIRING_SOON_THRESHOLD_SECONDS ? "expiring_soon" : "active",
  };
}

export async function publishWeddingRevision(
  db: D1Database,
  weddingId: string,
  actorId: string,
): Promise<
  | {
      ok: true;
      revision: PublicationRevisionRow;
      firstPublishedAt: string;
      expiresAt: string;
    }
  | { ok: false; status?: 400 | 404 | 410; errorCode?: string; error: string; validationErrors?: string[] }
> {
  const wedding = await db
    .prepare("SELECT * FROM weddings WHERE id = ?")
    .bind(weddingId)
    .first<WeddingRow>();

  if (!wedding) {
    return { ok: false, status: 404, errorCode: "NOT_FOUND", error: "Wedding not found" };
  }
  if (wedding.purged_at !== null) {
    return {
      ok: false,
      status: 410,
      errorCode: "WEDDING_PURGED",
      error: "Wedding has been permanently purged and cannot be published",
    };
  }
  if (wedding.expires_at !== null && Date.parse(wedding.expires_at) <= Date.now()) {
    return {
      ok: false,
      status: 410,
      errorCode: "WEDDING_EXPIRED",
      error: "Wedding has already expired and cannot be republished",
    };
  }

  if (!isValidIanaTimezone(wedding.timezone)) {
    return {
      ok: false,
      status: 400,
      errorCode: "VALIDATION_ERROR",
      error: "Invalid wedding timezone",
      validationErrors: [`wedding.timezone "${wedding.timezone}" is not a valid IANA timezone`],
    };
  }

  const [eventsRes, mediaRes, latestRev] = await Promise.all([
    db
      .prepare("SELECT * FROM wedding_events WHERE wedding_id = ? ORDER BY sort_order ASC, created_at ASC")
      .bind(weddingId)
      .all<WeddingEventRow>(),
    db
      .prepare("SELECT * FROM media_assets WHERE wedding_id = ? ORDER BY sort_order ASC, created_at ASC")
      .bind(weddingId)
      .all<MediaAssetRow>(),
    db
      .prepare(
        "SELECT MAX(revision_number) AS max_rev FROM publication_revisions WHERE wedding_id = ?",
      )
      .bind(weddingId)
      .first<{ max_rev: number | null }>(),
  ]);

  const snapshot = buildValidatedWeddingSnapshot(wedding, eventsRes.results, mediaRes.results);
  const validationErrors = validatePublishSnapshot(snapshot);
  if (validationErrors.length > 0) {
    return {
      ok: false,
      status: 400,
      errorCode: "VALIDATION_ERROR",
      error: validationErrors[0]!,
      validationErrors,
    };
  }

  const nextRevisionNumber = (latestRev?.max_rev ?? 0) + 1;
  const revId = `rev_${crypto.randomUUID()}`;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const defaultExpiresIso = new Date(
    nowMs + DEFAULT_WEDDING_EXPIRY_HOURS * 3600 * 1000,
  ).toISOString();
  const validatedJson = JSON.stringify(snapshot);

  // Atomic SQL commit-time guard:
  // - Rejects if wedding was purged or already expired concurrently.
  // - Sets first_published_at & expires_at (+15 days / 360h) ONLY on the first publish (COALESCE preserves existing deadline on subsequent publishes).
  const batchRes = await runAtomicBatch(db, [
    db
      .prepare(
        `INSERT INTO publication_revisions
         (id, wedding_id, revision_number, template_id, template_version, validated_content_json, published_by, published_at)
         SELECT ?, ?, ?, ?, ?, ?, ?, ?
         WHERE EXISTS (
           SELECT 1 FROM weddings
           WHERE id = ?
             AND purged_at IS NULL
             AND (expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
         )`,
      )
      .bind(
        revId,
        weddingId,
        nextRevisionNumber,
        wedding.template_id,
        wedding.template_version,
        validatedJson,
        actorId,
        nowIso,
        weddingId,
      ),
    db
      .prepare(
        `UPDATE weddings
         SET status = 'published',
             published_revision_id = ?,
             first_published_at = COALESCE(first_published_at, ?),
             expires_at = COALESCE(expires_at, ?),
             updated_at = ?
         WHERE id = ?
           AND purged_at IS NULL
           AND (expires_at IS NULL OR strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))`,
      )
      .bind(revId, nowIso, defaultExpiresIso, nowIso, weddingId),
  ]);

  if ((batchRes[0]?.meta.changes ?? 0) === 0 || (batchRes[1]?.meta.changes ?? 0) === 0) {
    const latest = await db
      .prepare("SELECT purged_at FROM weddings WHERE id = ?")
      .bind(weddingId)
      .first<{ purged_at: string | null }>();
    if (!latest || latest.purged_at !== null) {
      return {
        ok: false,
        status: 410,
        errorCode: "WEDDING_PURGED",
        error: "Wedding has been permanently purged and cannot be published",
      };
    }
    return {
      ok: false,
      status: 410,
      errorCode: "WEDDING_EXPIRED",
      error: "Wedding has expired and cannot be republished",
    };
  }

  const effectiveFirstPublishedAt = wedding.first_published_at ?? nowIso;
  const effectiveExpiresAt = wedding.expires_at ?? defaultExpiresIso;

  await recordAuditEvent(db, {
    actorId,
    weddingId,
    eventType: "wedding.published",
    metadata: {
      revisionId: revId,
      revisionNumber: nextRevisionNumber,
      templateId: wedding.template_id,
      templateVersion: wedding.template_version,
      expiresAt: effectiveExpiresAt,
    },
  });

  return {
    ok: true,
    revision: {
      id: revId,
      wedding_id: weddingId,
      revision_number: nextRevisionNumber,
      template_id: wedding.template_id,
      template_version: wedding.template_version,
      validated_content_json: validatedJson,
      published_by: actorId,
      published_at: nowIso,
    },
    firstPublishedAt: effectiveFirstPublishedAt,
    expiresAt: effectiveExpiresAt,
  };
}

export async function updateWeddingExpiry(
  db: D1Database,
  weddingId: string,
  actorId: string,
  input: {
    extendDays?: number;
    expiresAt?: string;
    confirmShorten?: boolean;
    expectedVersion?: number;
  },
): Promise<
  | {
      ok: true;
      weddingId: string;
      oldExpiresAt: string;
      expiresAt: string;
      expiryVersion: number;
    }
  | { ok: false; status: 400 | 404 | 409 | 410; error: string; message: string }
> {
  const wedding = await db
    .prepare("SELECT * FROM weddings WHERE id = ?")
    .bind(weddingId)
    .first<WeddingRow>();

  if (!wedding) {
    return { ok: false, status: 404, error: "NOT_FOUND", message: "Wedding not found" };
  }
  if (wedding.purged_at !== null) {
    return {
      ok: false,
      status: 410,
      error: "WEDDING_PURGED",
      message: "Purged wedding cannot be extended or reopened",
    };
  }
  if (wedding.status === "archived") {
    return {
      ok: false,
      status: 409,
      error: "WEDDING_ARCHIVED",
      message: "Archived wedding cannot update expiry",
    };
  }
  if (!wedding.first_published_at || !wedding.expires_at) {
    return {
      ok: false,
      status: 409,
      error: "WEDDING_NOT_PUBLISHED",
      message: "Draft wedding has no active expiry until first publish",
    };
  }

  const nowMs = Date.now();
  const currentExpMs = Date.parse(wedding.expires_at);
  if (Number.isNaN(currentExpMs) || currentExpMs <= nowMs) {
    return {
      ok: false,
      status: 410,
      error: "WEDDING_EXPIRED",
      message: "Expired wedding cannot be extended; create a new wedding order if needed",
    };
  }

  if (input.expectedVersion !== undefined && input.expectedVersion !== wedding.expiry_version) {
    return {
      ok: false,
      status: 409,
      error: "EXPIRY_VERSION_CONFLICT",
      message: `Expected expiry_version ${input.expectedVersion}, current is ${wedding.expiry_version}`,
    };
  }

  let newExpMs: number;
  if (input.extendDays !== undefined) {
    newExpMs = currentExpMs + input.extendDays * 24 * 3600 * 1000;
  } else if (input.expiresAt !== undefined) {
    newExpMs = Date.parse(input.expiresAt);
    if (Number.isNaN(newExpMs)) {
      return {
        ok: false,
        status: 400,
        error: "VALIDATION_ERROR",
        message: "Invalid expiresAt datetime",
      };
    }
    if (newExpMs <= nowMs) {
      return {
        ok: false,
        status: 400,
        error: "VALIDATION_ERROR",
        message: "New expiresAt must be strictly in the future",
      };
    }
    if (newExpMs < currentExpMs && input.confirmShorten !== true) {
      return {
        ok: false,
        status: 400,
        error: "CONFIRM_SHORTEN_REQUIRED",
        message: "Shortening expiresAt requires confirmShorten=true",
      };
    }
  } else {
    return {
      ok: false,
      status: 400,
      error: "VALIDATION_ERROR",
      message: "Provide extendDays or expiresAt",
    };
  }

  if (newExpMs - nowMs > MAX_EXPIRY_FUTURE_MS) {
    return {
      ok: false,
      status: 400,
      error: "VALIDATION_ERROR",
      message: "New expiresAt cannot exceed 5 years from now",
    };
  }

  const newExpiresIso = new Date(newExpMs).toISOString();
  const nowIso = new Date(nowMs).toISOString();
  const targetVersion = input.expectedVersion ?? wedding.expiry_version;

  // Atomic SQL commit guard: races cleanly with concurrent expiry, cleanup purge, or concurrent extend
  const updateRes = await db
    .prepare(
      `UPDATE weddings
       SET expires_at = ?,
           expiry_version = expiry_version + 1,
           updated_at = ?
       WHERE id = ?
         AND purged_at IS NULL
         AND status != 'archived'
         AND expires_at IS NOT NULL
         AND strftime('%Y-%m-%dT%H:%M:%fZ', expires_at) > strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
         AND expiry_version = ?`,
    )
    .bind(newExpiresIso, nowIso, weddingId, targetVersion)
    .run();

  if ((updateRes.meta.changes ?? 0) === 0) {
    const latest = await db
      .prepare("SELECT status, purged_at, expires_at, expiry_version FROM weddings WHERE id = ?")
      .bind(weddingId)
      .first<Pick<WeddingRow, "status" | "purged_at" | "expires_at" | "expiry_version">>();

    if (!latest || latest.purged_at !== null) {
      return {
        ok: false,
        status: 410,
        error: "WEDDING_PURGED",
        message: "Wedding was purged before expiry update committed",
      };
    }
    if (latest.expires_at && Date.parse(latest.expires_at) <= Date.now()) {
      return {
        ok: false,
        status: 410,
        error: "WEDDING_EXPIRED",
        message: "Wedding expired before extension committed",
      };
    }
    return {
      ok: false,
      status: 409,
      error: "EXPIRY_VERSION_CONFLICT",
      message: "Concurrent expiry update detected; please refresh and retry",
    };
  }

  const newVersion = targetVersion + 1;
  await recordAuditEvent(db, {
    actorId,
    weddingId,
    eventType: "wedding.expiry_updated",
    metadata: {
      oldExpiresAt: wedding.expires_at,
      newExpiresAt: newExpiresIso,
      expiryVersion: newVersion,
    },
  });

  return {
    ok: true,
    weddingId,
    oldExpiresAt: wedding.expires_at,
    expiresAt: newExpiresIso,
    expiryVersion: newVersion,
  };
}
