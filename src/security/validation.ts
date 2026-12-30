import { z } from "zod";

/**
 * Validate URLs strictly allowing http: or https: only (blocks javascript:, data:, vbscript:).
 */
export function isSafeHttpUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function isSafeAssetUrl(raw: string): boolean {
  if (raw.startsWith("/") && !raw.startsWith("//")) {
    return !/[<>"'`]/.test(raw);
  }
  return isSafeHttpUrl(raw);
}

/**
 * Strip HTML tags, script/style payloads, and control characters for plain-text storage.
 */
export function sanitizePlainText(input: string): string {
  return input
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\r\n/g, "\n")
    .trim();
}

/**
 * Escape a CSV field safely and neutralize spreadsheet formula injection (=, +, -, @, \t, \r).
 */
export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

const safeHttpUrlSchema = z
  .string()
  .max(500)
  .refine((val) => isSafeHttpUrl(val), "URL must use http:// or https://");

const safeAssetUrlSchema = z
  .string()
  .min(1)
  .max(500)
  .refine((val) => isSafeAssetUrl(val), "Asset URL must be a safe relative path or http(s) URL");

export const bootstrapAdminSchema = z.object({
  email: z.string().email().max(160),
  displayName: z.string().min(1).max(120),
  password: z.string().min(8).max(128),
  role: z.enum(["studio_admin", "studio_editor", "couple_viewer"]).default("studio_admin"),
});

export const loginSchema = z.object({
  email: z.string().email().max(160),
  password: z.string().min(1).max(128),
});

const ALLOWED_TEXT_SLOT_KEYS = new Set([
  "hero.groom",
  "hero.bride",
  "hero.save",
  "names.headline",
  "names.story",
  "dress.copy",
  "footer.copy",
]);

const ALLOWED_IMAGE_SLOT_KEYS = new Set([
  "hero",
  "arch",
  "gallery-1",
  "gallery-2",
  "gallery-3",
  "gallery-4",
]);

const textSlotOverrideSchema = z
  .object({
    fontFamily: z.enum(["condensed", "serif", "sans"]).optional(),
    fontSizeScale: z.number().min(0.75).max(1.35).optional(),
    color: z
      .string()
      .regex(/^#[0-9A-Fa-f]{6}$/)
      .optional(),
    align: z.enum(["left", "center", "right"]).optional(),
    offsetX: z.number().min(-24).max(24).optional(),
    offsetY: z.number().min(-24).max(24).optional(),
    customText: z.string().max(400).optional(),
  })
  .strict();

export const MAX_MEDIA_UPLOAD_BYTES = 512 * 1024; // 512 KB safe D1 Free Tier bound

/**
 * Verifies real image magic bytes (JPEG, PNG, WebP) so spoofed MIME/SVG/HTML uploads are rejected.
 */
export function detectSafeImageContentType(
  bytes: Uint8Array,
): "image/jpeg" | "image/png" | "image/webp" | null {
  if (bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return "image/png";
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return "image/webp";
  }
  return null;
}

const imageSlotOverrideSchema = z
  .object({
    mode: z.enum(["unset", "selected", "cleared"]).optional(),
    mediaId: z.string().min(1).max(80).optional(),
    url: z
      .string()
      .max(1000)
      .refine((v) => v === "" || isSafeAssetUrl(v), {
        message: "Image slot URL must be empty or a safe asset URL",
      })
      .optional(),
    alt: z.string().max(160).optional(),
    posX: z.number().min(0).max(100).optional(),
    posY: z.number().min(0).max(100).optional(),
    zoom: z.number().min(1).max(2).optional(),
  })
  .strict();

export const visualOverridesSchema = z
  .object({
    schemaVersion: z.literal(1),
    templateId: z
      .string()
      .regex(/^[a-z0-9-]+$/)
      .max(64),
    templateVersion: z
      .string()
      .regex(/^[a-zA-Z0-9._-]+$/)
      .max(32),
    textSlots: z
      .record(z.string(), textSlotOverrideSchema)
      .refine(
        (rec) => Object.keys(rec).every((k) => ALLOWED_TEXT_SLOT_KEYS.has(k)),
        { message: "Unknown text slot key in visualOverrides" },
      )
      .default({}),
    imageSlots: z
      .record(z.string(), imageSlotOverrideSchema)
      .refine(
        (rec) => Object.keys(rec).every((k) => ALLOWED_IMAGE_SLOT_KEYS.has(k)),
        { message: "Unknown image slot key in visualOverrides" },
      )
      .default({}),
  })
  .strict();

const weddingThemeSchema = z
  .object({
    accent: z
      .string()
      .regex(/^#[0-9A-Fa-f]{6}$/)
      .optional(),
    background: z
      .string()
      .regex(/^#[0-9A-Fa-f]{6}$/)
      .optional(),
    visualOverrides: visualOverridesSchema.optional(),
  })
  .passthrough();

export const createWeddingSchema = z.object({
  studioId: z.string().min(1).max(64).default("studio-default"),
  slug: z
    .string()
    .min(3)
    .max(80)
    .regex(/^[a-z0-9-]+$/, "Slug must contain only lowercase letters, numbers, and hyphens"),
  title: z.string().min(1).max(200),
  brideName: z.string().min(1).max(120),
  groomName: z.string().min(1).max(120),
  timezone: z.string().min(1).max(64).default("Asia/Ho_Chi_Minh"),
  templateId: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .max(64)
    .default("ivory"),
  templateVersion: z
    .string()
    .regex(/^[a-zA-Z0-9._-]+$/)
    .max(32)
    .default("1"),
  theme: weddingThemeSchema.default({ accent: "#922B3E" }),
  draftContent: z
    .object({
      brideParents: z.string().max(200).optional(),
      groomParents: z.string().max(200).optional(),
      story: z.string().max(2000).optional(),
      publicGuestbook: z.boolean().optional(),
    })
    .default({}),
  retentionDays: z.number().int().min(7).max(3650).default(365),
});

export const updateWeddingSchema = z.object({
  title: z.string().min(1).max(200).optional(),
  brideName: z.string().min(1).max(120).optional(),
  groomName: z.string().min(1).max(120).optional(),
  timezone: z.string().min(1).max(64).optional(),
  templateId: z
    .string()
    .regex(/^[a-z0-9-]+$/)
    .max(64)
    .optional(),
  templateVersion: z
    .string()
    .regex(/^[a-zA-Z0-9._-]+$/)
    .max(32)
    .optional(),
  theme: weddingThemeSchema.optional(),
  draftContent: z
    .object({
      brideParents: z.string().max(200).optional(),
      groomParents: z.string().max(200).optional(),
      story: z.string().max(2000).optional(),
      publicGuestbook: z.boolean().optional(),
    })
    .optional(),
  retentionDays: z.number().int().min(7).max(3650).optional(),
  status: z.enum(["draft", "archived"]).optional(),
});

export const createWeddingEventSchema = z.object({
  slug: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9-]+$/),
  side: z.enum(["groom", "bride", "both"]).default("both"),
  title: z.string().min(1).max(160),
  localDatetime: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/, "Must be YYYY-MM-DDTHH:mm(:ss)"),
  timezone: z.string().min(1).max(64).default("Asia/Ho_Chi_Minh"),
  venue: z.string().min(1).max(200),
  address: z.string().max(300).default(""),
  mapsUrl: safeHttpUrlSchema.optional().nullable(),
  lunarDateDisplay: z.string().max(120).optional().nullable(),
  sortOrder: z.number().int().min(0).max(100).default(0),
});

export const createMediaAssetSchema = z.object({
  objectKey: z.string().min(1).max(200),
  url: safeAssetUrlSchema,
  width: z.number().int().positive().max(10000).optional().nullable(),
  height: z.number().int().positive().max(10000).optional().nullable(),
  alt: z.string().max(200).default(""),
  sortOrder: z.number().int().min(0).max(100).default(0),
  visibility: z.enum(["public", "private"]).default("public"),
});

export const csvPreviewSchema = z.object({
  csv: z.string().min(1).max(512_000), // 512 KB cap
});

export const csvCommitSchema = z.object({
  csv: z.string().min(1).max(512_000),
  idempotencyKey: z.string().min(4).max(128),
  duplicateStrategy: z.enum(["create_separate", "overwrite_existing"]).default("create_separate"),
  expiresAt: z.string().datetime().optional().nullable(),
});

export const inviteActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("issue"),
    guestId: z.string().min(1).max(64),
    expiresAt: z.string().datetime().optional().nullable(),
  }),
  z.object({
    action: z.literal("revoke"),
    inviteId: z.string().min(1).max(64),
  }),
  z.object({
    action: z.literal("reissue"),
    guestId: z.string().min(1).max(64),
    expiresAt: z.string().datetime().optional().nullable(),
  }),
  z.object({
    action: z.literal("reveal_link"),
    inviteId: z.string().min(1).max(64),
  }),
]);

export const publicResolveSchema = z.object({
  token: z.string().min(16).max(256),
});

export const publicRsvpSchema = z.object({
  token: z.string().min(16).max(256),
  eventId: z.string().min(1).max(64),
  status: z.enum(["attending", "declined", "maybe"]),
  partySize: z.number().int().min(0).max(20),
  note: z.string().max(300).optional(),
  requestId: z.string().min(8).max(128),
});

export const publicWishSchema = z.object({
  token: z.string().min(16).max(256),
  message: z.string().min(1).max(1000),
  requestId: z.string().min(8).max(128),
});

export const deliveryPreviewSchema = z.object({
  inviteIds: z.array(z.string().min(1).max(64)).min(1).max(50),
  messageTemplate: z.string().max(500).optional(),
});

export const deliveryMarkSharedSchema = z.object({
  inviteId: z.string().min(1).max(64),
  idempotencyKey: z.string().min(4).max(128),
  messagePreview: z.string().max(600).default(""),
});

export const updateWeddingExpirySchema = z
  .object({
    extendDays: z.number().int().min(1).max(365).optional(),
    expiresAt: z
      .string()
      .datetime({ offset: true, message: "expiresAt must be an ISO-8601 datetime with explicit timezone offset" })
      .optional(),
    confirmShorten: z.boolean().optional(),
    expectedVersion: z.number().int().min(1).optional(),
  })
  .refine(
    (d) => (d.extendDays !== undefined) !== (d.expiresAt !== undefined),
    "Provide exactly one of extendDays or expiresAt",
  );

export const deliveryMockDispatchSchema = z.object({
  inviteId: z.string().min(1).max(64),
  idempotencyKey: z.string().min(4).max(128),
  channel: z.enum(["mock_v2", "sms_disabled", "messenger_disabled"]).default("mock_v2"),
  simulateOutcome: z.enum(["sent", "rate_limit_429", "permanent_invalid"]).default("sent"),
  maxAttempts: z.number().int().min(1).max(5).default(3),
});
