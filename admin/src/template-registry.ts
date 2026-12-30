export interface RegisteredTemplateEntry {
  id: string;
  version: string;
  code: string;
  name: string;
  description: string;
  canonicalPreviewUrl: string;
  allowedAliases: string[];
  hasGuestRenderer: boolean;
  capabilities: {
    rsvp: boolean;
    wishes: boolean;
  };
  sourceCommit?: string;
}

export const TEMPLATES_PREVIEW_ORIGIN = "https://wedding-templates-preview.wedding-core.workers.dev";
export const DEFAULT_TEMPLATE_ID = "noir-editorial";
export const DEFAULT_TEMPLATE_VERSION = "14.0";

/**
 * Official allowlisted Template Library for Wedding Admin V1 + T0.
 * - Never stores private/unguessable review URLs.
 * - Arbitrary third-party URLs are strictly rejected (0 external fetches).
 * - Each published wedding pins immutable `(templateId, templateVersion)` in Core snapshot.
 */
export const REGISTERED_TEMPLATES: readonly RegisteredTemplateEntry[] = [
  {
    id: "noir-editorial",
    version: "14.0",
    code: "WB-05",
    name: "WB-05 · Noir Editorial (V14)",
    description:
      "Thiệp phong cách tạp chí đen-kem sang trọng, giữ nguyên hiệu ứng mở cánh, chồng tên nửa chữ, lớp hoa một bên và album trượt ngang. Không kèm khung RSVP/Lời chúc theo cấu hình riêng WB-05.",
    canonicalPreviewUrl: `${TEMPLATES_PREVIEW_ORIGIN}/templates/noir-editorial/14.0/`,
    allowedAliases: [
      "wb-05",
      "wb05",
      "noir-editorial",
      "noir-editorial@14.0",
      "noir-editorial/14.0",
      "noir-editorial-v14",
    ],
    hasGuestRenderer: true,
    capabilities: { rsvp: false, wishes: false },
    sourceCommit: "bc033b7f2a994cdc905132057827e8f700ccefe8",
  },
  {
    id: "champagne-paper",
    version: "18.0",
    code: "CP-18",
    name: "Champagne Paper (V18)",
    description:
      "Thiệp giấy kem Champagne sang trọng với cơ chế xé giấy một chiều, chữ hero theo tiến độ, lời mời hiện từng ký tự, hai tay alpha chạm ngón, lịch/đếm ngược theo sự kiện và nhạc nền tùy chọn phát một lần 20 giây.",
    canonicalPreviewUrl: `${TEMPLATES_PREVIEW_ORIGIN}/templates/champagne-paper/18.0/`,
    allowedAliases: [
      "cp-18",
      "cp18",
      "v18",
      "champagne-paper",
      "champagne-paper@18.0",
      "champagne-paper/18.0",
      "champagne-v18",
    ],
    hasGuestRenderer: true,
    capabilities: { rsvp: false, wishes: false },
  },
  {
    id: "ivory",
    version: "1",
    code: "PRESET-IVORY",
    name: "Ngà cổ điển (Ivory)",
    description: "Mẫu cơ bản mặc định (chưa có trình hiển thị khách mời).",
    canonicalPreviewUrl: "",
    allowedAliases: ["ivory", "ivory@1"],
    hasGuestRenderer: false,
    capabilities: { rsvp: true, wishes: true },
  },
  {
    id: "minimal",
    version: "1",
    code: "PRESET-MINIMAL",
    name: "Tối giản hiện đại (Minimal)",
    description: "Mẫu cơ bản mặc định (chưa có trình hiển thị khách mời).",
    canonicalPreviewUrl: "",
    allowedAliases: ["minimal", "minimal@1"],
    hasGuestRenderer: false,
    capabilities: { rsvp: true, wishes: true },
  },
  {
    id: "floral",
    version: "1",
    code: "PRESET-FLORAL",
    name: "Hoa lãng mạn (Floral)",
    description: "Mẫu cơ bản mặc định (chưa có trình hiển thị khách mời).",
    canonicalPreviewUrl: "",
    allowedAliases: ["floral", "floral@1"],
    hasGuestRenderer: false,
    capabilities: { rsvp: true, wishes: true },
  },
];

export type TemplateLinkResolution =
  | { ok: true; entry: RegisteredTemplateEntry; matchedBy: "alias" | "preview_url" }
  | { ok: false; reason: string };

/**
 * Resolves a studio staff input (registered alias OR official allowlisted preview URL)
 * against the template library. Strictly rejects arbitrary websites and never performs network fetch.
 */
export function resolveRegisteredTemplateInput(
  rawInput: string,
  catalog: readonly RegisteredTemplateEntry[] = REGISTERED_TEMPLATES,
): TemplateLinkResolution {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { ok: false, reason: "Vui lòng dán URL mẫu đã đăng ký hoặc nhập mã mẫu (ví dụ: WB-05)." };
  }

  const lower = trimmed.toLowerCase();

  // 1. Direct alias match (ONLY templates with an active guest renderer are accepted!)
  for (const entry of catalog) {
    if (entry.allowedAliases.some((a) => a.toLowerCase() === lower)) {
      if (!entry.hasGuestRenderer) {
        return {
          ok: false,
          reason: `Mẫu "${entry.name}" chưa có trình hiển thị khách mời nên chưa thể tạo hoặc gắn. Hãy dùng mẫu đã sẵn sàng (WB-05 · Noir Editorial V14).`,
        };
      }
      return { ok: true, entry, matchedBy: "alias" };
    }
  }

  // 2. Strict allowlisted preview URL match (HTTPS only, exact origin + /templates/<id>/<version>/)
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      ok: false,
      reason:
        "Mã mẫu hoặc đường dẫn không hợp lệ. Chỉ chấp nhận mẫu đã đăng ký trong thư viện (ví dụ: WB-05 hoặc URL preview chính thức).",
    };
  }

  if (parsed.protocol !== "https:") {
    return {
      ok: false,
      reason: "Không chấp nhận URL không phải HTTPS hoặc URL website tùy ý.",
    };
  }

  if (parsed.origin.toLowerCase() !== TEMPLATES_PREVIEW_ORIGIN.toLowerCase()) {
    return {
      ok: false,
      reason:
        "URL này không thuộc thư viện mẫu được phép. Hệ thống không nhận URL website tùy ý bên ngoài.",
    };
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, "").toLowerCase();
  for (const entry of catalog) {
    if (!entry.canonicalPreviewUrl) continue;
    const canonPath = new URL(entry.canonicalPreviewUrl).pathname.replace(/\/+$/, "").toLowerCase();
    if (normalizedPath === canonPath || normalizedPath === `${canonPath}/index.html`) {
      if (!entry.hasGuestRenderer) {
        return {
          ok: false,
          reason: `Mẫu "${entry.name}" chưa có trình hiển thị khách mời.`,
        };
      }
      return { ok: true, entry, matchedBy: "preview_url" };
    }
  }

  return {
    ok: false,
    reason:
      "Đường dẫn mẫu chưa được đăng ký trong thư viện cho phép. Hãy dùng đúng link mẫu WB-05 chính thức.",
  };
}

/**
 * Resolves an already-published wedding snapshot strictly by immutable `(templateId, templateVersion)`.
 * Deleting preview aliases or adding newer versions (e.g. 15.0) NEVER alters an already-published 14.0 link.
 */
export function resolvePublishedTemplateSnapshot(
  templateId: string,
  templateVersion: string,
  catalog: readonly RegisteredTemplateEntry[] = REGISTERED_TEMPLATES,
): RegisteredTemplateEntry | null {
  return (
    catalog.find((e) => e.id === templateId && e.version === templateVersion) ?? null
  );
}

export function defaultVersionForTemplateId(templateId: string): string {
  const found = REGISTERED_TEMPLATES.find((e) => e.id === templateId);
  return found?.version ?? "1";
}

/**
 * Checks whether a `(templateId, templateVersion)` pair has a live guest renderer.
 * Used by Admin to block publishing weddings whose template/version has no renderer yet
 * without mutating existing wedding snapshots automatically.
 */
export function hasGuestRendererForTemplate(
  templateId: string,
  templateVersion: string,
  catalog: readonly RegisteredTemplateEntry[] = REGISTERED_TEMPLATES,
): boolean {
  const entry = resolvePublishedTemplateSnapshot(templateId, templateVersion, catalog);
  return Boolean(entry?.hasGuestRenderer);
}

/**
 * Click-time guard for Create / Attach Template actions (Dot T0 R1 P1 fix).
 * Always re-validates the LIVE current input string so editing the URL box to an
 * invalid URL after a previous recognition can NEVER create or attach the stale template.
 */
export function validateTemplateLinkAction(
  currentInput: string,
  catalog: readonly RegisteredTemplateEntry[] = REGISTERED_TEMPLATES,
): TemplateLinkResolution {
  return resolveRegisteredTemplateInput(currentInput, catalog);
}
