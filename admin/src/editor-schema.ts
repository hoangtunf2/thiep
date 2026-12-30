export type EditorFontChoice = "condensed" | "serif" | "sans" | "script";
export type EditorTextAlign = "left" | "center" | "right";

export type TextSlotKey =
  | "hero.groom"
  | "hero.bride"
  | "hero.save"
  | "names.headline"
  | "names.story"
  | "dress.copy"
  | "footer.copy"
  | "hero.copy"
  | "couple.groom"
  | "couple.bride"
  | "welcome.copy";

export type ImageSlotKey =
  | "hero"
  | "arch"
  | "gallery-1"
  | "gallery-2"
  | "gallery-3"
  | "gallery-4"
  | "hero.photo"
  | "venue.photo"
  | "hands.photo";

export interface OptionalMusicConfig {
  enabled: boolean;
  mediaId?: string;
  url?: string;
  durationSeconds?: number;
}

export interface TextSlotOverride {
  fontFamily?: EditorFontChoice;
  fontSizeScale?: number;
  color?: string;
  align?: EditorTextAlign;
  offsetX?: number;
  offsetY?: number;
  customText?: string;
}

export type ImageSlotMode = "unset" | "selected" | "cleared";

export interface ImageSlotOverride {
  mode?: ImageSlotMode;
  mediaId?: string;
  url?: string;
  alt?: string;
  posX?: number;
  posY?: number;
  zoom?: number;
  rotate?: number;
}

export interface EffectiveImageSlotResult {
  key: ImageSlotKey;
  status: "default" | "selected" | "cleared" | "empty";
  mediaId: string | null;
  url: string | null;
  alt: string;
  posX: number;
  posY: number;
  zoom: number;
  rotate: number;
}

export interface WeddingMediaSummary {
  id?: string;
  url: string;
  alt: string;
}

/**
 * Canonical 3-state image slot resolver shared identically between Admin Editor and Guest WB-05 V14.
 * - Strictly intersects overrides against `publicMedia` of THIS wedding (never accepts foreign URLs).
 * - Crop-only overrides (`mode: "unset"` or no mediaId/url) preserve the slot's default image AND keep other album slots intact!
 * - Explicit `mode: "cleared"` hides ONLY that slot without affecting sibling slots.
 */
export function resolveEffectiveImageSlots(
  publicMedia: readonly WeddingMediaSummary[],
  imageSlots: Partial<Record<ImageSlotKey, ImageSlotOverride>> | undefined | null,
): Record<ImageSlotKey, EffectiveImageSlotResult> {
  const byId = new Map<string, WeddingMediaSummary>();
  const byUrl = new Map<string, WeddingMediaSummary>();
  for (const m of publicMedia) {
    if (m.id) byId.set(m.id, m);
    if (m.url) byUrl.set(m.url, m);
  }

  const defaults: Record<ImageSlotKey, WeddingMediaSummary | null> = {
    hero: publicMedia[0] ?? null,
    arch: publicMedia.length >= 2 ? (publicMedia[1] ?? null) : null,
    "gallery-1": publicMedia.length >= 2 ? (publicMedia[0] ?? null) : null,
    "gallery-2": publicMedia.length >= 2 ? (publicMedia[1] ?? null) : null,
    "gallery-3": publicMedia.length >= 3 ? (publicMedia[2] ?? null) : null,
    "gallery-4": publicMedia.length >= 4 ? (publicMedia[3] ?? null) : null,
    "hero.photo": publicMedia[0] ?? null,
    "venue.photo": null,
    "hands.photo": null,
  };

  const keys: ImageSlotKey[] = [
    "hero",
    "arch",
    "gallery-1",
    "gallery-2",
    "gallery-3",
    "gallery-4",
    "hero.photo",
    "venue.photo",
    "hands.photo",
  ];
  const out = {} as Record<ImageSlotKey, EffectiveImageSlotResult>;

  for (const key of keys) {
    const ov = imageSlots?.[key];
    const def = defaults[key];
    const posX = clampNumber(ov?.posX ?? 50, 0, 100);
    const posY = clampNumber(ov?.posY ?? 50, 0, 100);
    const zoom = clampNumber(ov?.zoom ?? 1, 1, 2);
    const rotate = clampNumber(ov?.rotate ?? 0, -180, 180);

    if (ov?.mode === "cleared" || (ov?.mode === undefined && ov?.url === "")) {
      out[key] = { key, status: "cleared", mediaId: null, url: null, alt: "", posX, posY, zoom, rotate };
      continue;
    }

    const wantsSelected = ov?.mode === "selected" || Boolean(ov?.mediaId) || Boolean(ov?.url);
    if (wantsSelected && ov) {
      const matched =
        (ov.mediaId ? byId.get(ov.mediaId) : undefined) ??
        (ov.url ? byUrl.get(ov.url) : undefined);
      if (matched) {
        out[key] = {
          key,
          status: "selected",
          mediaId: matched.id ?? null,
          url: matched.url,
          alt: (ov.alt && ov.alt.trim()) || matched.alt || "Ảnh cặp đôi",
          posX,
          posY,
          zoom,
          rotate,
        };
        continue;
      }
    }

    if (def) {
      out[key] = {
        key,
        status: "default",
        mediaId: def.id ?? null,
        url: def.url,
        alt: def.alt || "Ảnh cặp đôi",
        posX,
        posY,
        zoom,
        rotate,
      };
    } else {
      out[key] = { key, status: "empty", mediaId: null, url: null, alt: "", posX, posY, zoom, rotate };
    }
  }

  return out;
}

export interface VisualOverridesPayload {
  schemaVersion: 1;
  templateId: string;
  templateVersion: string;
  textSlots: Partial<Record<TextSlotKey, TextSlotOverride>>;
  imageSlots: Partial<Record<ImageSlotKey, ImageSlotOverride>>;
}

export interface EditableSlotDefinition {
  key: TextSlotKey | ImageSlotKey;
  kind: "text" | "image";
  sectionId: string;
  label: string;
  coreField?: "groomName" | "brideName" | "story";
  defaultFont?: EditorFontChoice;
  defaultColor?: string;
  defaultAlign?: EditorTextAlign;
  defaultText?: string;
}

export interface EditableSectionDefinition {
  id: string;
  label: string;
  editable: boolean;
  note?: string;
  slots: EditableSlotDefinition[];
}

export interface TemplateEditableSchema {
  schemaVersion: 1;
  templateId: string;
  templateVersion: string;
  sections: EditableSectionDefinition[];
}

export const ALLOWED_EDITOR_FONTS: ReadonlyArray<{ value: EditorFontChoice; label: string }> = [
  { value: "condensed", label: "Barlow Condensed (Tiêu đề tạp chí)" },
  { value: "serif", label: "Cormorant Garamond (Thanh lịch có chân)" },
  { value: "script", label: "Great Vibes (Viết tay lãng mạn)" },
  { value: "sans", label: "Không chân hệ thống (Rõ nét dễ đọc)" },
];

export const ALLOWED_EDITOR_SWATCHES: readonly string[] = [
  "#252120",
  "#F8F5EA",
  "#695A4A",
  "#9F1239",
  "#1E293B",
  "#4E4035",
];

/**
 * Canonical Editable Schema for WB-05 Noir Editorial (V14).
 * Every future AI template must provide a compatible schema with stable slot IDs & value bounds.
 */
export const WB05_V14_EDITABLE_SCHEMA: TemplateEditableSchema = {
  schemaVersion: 1,
  templateId: "noir-editorial",
  templateVersion: "14.0",
  sections: [
    {
      id: "hero",
      label: "Trang bìa & Tên cặp đôi",
      editable: true,
      slots: [
        {
          key: "hero.groom",
          kind: "text",
          sectionId: "hero",
          label: "Tên chú rể (đồng bộ toàn thiệp)",
          coreField: "groomName",
          defaultFont: "condensed",
          defaultColor: "#252120",
          defaultAlign: "center",
        },
        {
          key: "hero.bride",
          kind: "text",
          sectionId: "hero",
          label: "Tên cô dâu (đồng bộ toàn thiệp)",
          coreField: "brideName",
          defaultFont: "condensed",
          defaultColor: "#252120",
          defaultAlign: "center",
        },
        {
          key: "hero",
          kind: "image",
          sectionId: "hero",
          label: "Ảnh chính cặp đôi (hero)",
        },
      ],
    },
    {
      id: "names",
      label: "Lời mời & Câu chuyện",
      editable: true,
      slots: [
        {
          key: "names.headline",
          kind: "text",
          sectionId: "names",
          label: "Tiêu đề lời mời",
          defaultFont: "condensed",
          defaultColor: "#F8F5EA",
          defaultAlign: "center",
          defaultText: "KÍNH MỜI BẠN!",
        },
        {
          key: "names.story",
          kind: "text",
          sectionId: "names",
          label: "Lời ngỏ / Câu chuyện cặp đôi",
          coreField: "story",
          defaultFont: "serif",
          defaultColor: "#F8F5EA",
          defaultAlign: "center",
        },
      ],
    },
    {
      id: "calendar",
      label: "Lịch ngày cưới",
      editable: false,
      note: "Ngày giờ được lấy trực tiếp từ sự kiện trong tab Lịch cưới & địa điểm để tránh lệch thông tin.",
      slots: [],
    },
    {
      id: "venue",
      label: "Địa điểm tổ chức",
      editable: false,
      note: "Địa điểm và nút Chỉ đường lấy theo quyền sự kiện của từng khách; ảnh địa điểm để trống vì chưa có mapping riêng theo sự kiện.",
      slots: [],
    },
    {
      id: "arch",
      label: "Ảnh vòm & Hoa một bên",
      editable: true,
      slots: [
        {
          key: "arch",
          kind: "image",
          sectionId: "arch",
          label: "Ảnh vòm cặp đôi (arch)",
        },
      ],
    },
    {
      id: "dress",
      label: "Dress Code",
      editable: true,
      slots: [
        {
          key: "dress.copy",
          kind: "text",
          sectionId: "dress",
          label: "Ghi chú trang phục",
          defaultFont: "serif",
          defaultColor: "#252120",
          defaultAlign: "center",
          defaultText:
            "Sự hiện diện của bạn là niềm vui của chúng mình. Hãy chọn trang phục theo những tông màu nhẹ nhàng này nếu thuận tiện.",
        },
      ],
    },
    {
      id: "album",
      label: "Album cưới (4 khung)",
      editable: true,
      slots: [
        { key: "gallery-1", kind: "image", sectionId: "album", label: "Ảnh album 1 (gallery-1)" },
        { key: "gallery-2", kind: "image", sectionId: "album", label: "Ảnh album 2 (gallery-2)" },
        { key: "gallery-3", kind: "image", sectionId: "album", label: "Ảnh album 3 (gallery-3)" },
        { key: "gallery-4", kind: "image", sectionId: "album", label: "Ảnh album 4 (gallery-4)" },
      ],
    },
    {
      id: "footer",
      label: "Lời kết cuối thiệp",
      editable: true,
      slots: [
        {
          key: "footer.copy",
          kind: "text",
          sectionId: "footer",
          label: "Lời cảm ơn cuối thiệp",
          defaultFont: "serif",
          defaultColor: "#252120",
          defaultAlign: "center",
          defaultText: "Trân trọng kính mời bạn đến chung vui cùng chúng mình trong ngày trọng đại.",
        },
      ],
    },
  ],
};

/**
 * Canonical Editable Schema for Champagne Paper (V18), mapped directly from editable-manifest.json.
 */
export const CHAMPAGNE_V18_EDITABLE_SCHEMA: TemplateEditableSchema = {
  schemaVersion: 1,
  templateId: "champagne-paper",
  templateVersion: "18.0",
  sections: [
    {
      id: "hero",
      label: "Ảnh cưới chính & Lời mở đầu",
      editable: true,
      slots: [
        {
          key: "hero.photo",
          kind: "image",
          sectionId: "hero",
          label: "Ảnh cưới chính (hero.photo)",
        },
        {
          key: "hero.copy",
          kind: "text",
          sectionId: "hero",
          label: "Câu mở đầu (nhiều dòng)",
          defaultFont: "script",
          defaultColor: "#F8F5EA",
          defaultAlign: "center",
          defaultText: "Từ hôm nay,\nmình cùng nhau\nđi hết tháng năm.",
        },
      ],
    },
    {
      id: "welcome",
      label: "Tên cặp đôi & Lời mời",
      editable: true,
      slots: [
        {
          key: "couple.groom",
          kind: "text",
          sectionId: "welcome",
          label: "Tên chú rể (đồng bộ chữ ký cuối)",
          coreField: "groomName",
          defaultFont: "serif",
          defaultColor: "#252120",
          defaultAlign: "center",
        },
        {
          key: "couple.bride",
          kind: "text",
          sectionId: "welcome",
          label: "Tên cô dâu (đồng bộ chữ ký cuối)",
          coreField: "brideName",
          defaultFont: "serif",
          defaultColor: "#252120",
          defaultAlign: "center",
        },
        {
          key: "welcome.copy",
          kind: "text",
          sectionId: "welcome",
          label: "Lời mời (hiện từng ký tự)",
          coreField: "story",
          defaultFont: "serif",
          defaultColor: "#252120",
          defaultAlign: "center",
        },
      ],
    },
    {
      id: "calendar",
      label: "Lịch & Đếm ngược",
      editable: false,
      note: "Ngày cưới, lịch tháng và đồng hồ đếm ngược tự đồng bộ theo sự kiện trong tab Lịch cưới & địa điểm.",
      slots: [],
    },
    {
      id: "venue",
      label: "Địa điểm & Lịch trình",
      editable: true,
      note: "Tên địa điểm, địa chỉ, nút Chỉ đường và lịch trình lấy theo sự kiện được mời. Ảnh địa điểm để trống mặc định trừ khi gắn ảnh riêng.",
      slots: [
        {
          key: "venue.photo",
          kind: "image",
          sectionId: "venue",
          label: "Ảnh nền địa điểm (tùy chọn)",
        },
      ],
    },
    {
      id: "dress",
      label: "Sắc màu ngày cưới",
      editable: true,
      slots: [
        {
          key: "dress.copy",
          kind: "text",
          sectionId: "dress",
          label: "Ghi chú trang phục",
          defaultFont: "serif",
          defaultColor: "#252120",
          defaultAlign: "center",
          defaultText:
            "Chúng mình sẽ rất vui nếu bạn chọn những sắc màu nhẹ nhàng, hài hòa cùng không gian tiệc.",
        },
      ],
    },
    {
      id: "footer",
      label: "Lời kết & Chữ ký cặp đôi",
      editable: true,
      slots: [
        {
          key: "footer.copy",
          kind: "text",
          sectionId: "footer",
          label: "Lời cảm ơn cuối thiệp",
          defaultFont: "serif",
          defaultColor: "#252120",
          defaultAlign: "center",
          defaultText: "Sự hiện diện của bạn là món quà quý giá nhất của chúng mình.",
        },
      ],
    },
    {
      id: "music",
      label: "Nhạc nền thiệp (tùy chọn)",
      editable: false,
      note: "Mặc định im lặng. Nếu tải file nhạc có bản quyền (MP3/M4A/OGG/WAV ≤ 1 MB), thiệp chỉ phát 1 lần khoảng 20 giây sau khi xé mở hết giấy (không nút điều khiển).",
      slots: [],
    },
  ],
};

export function getEditableSchemaForTemplate(
  templateId: string,
  templateVersion: string,
): TemplateEditableSchema | null {
  if (templateId === "noir-editorial" && templateVersion === "14.0") {
    return WB05_V14_EDITABLE_SCHEMA;
  }
  if (templateId === "champagne-paper" && templateVersion === "18.0") {
    return CHAMPAGNE_V18_EDITABLE_SCHEMA;
  }
  return null;
}

export function parseOptionalMusicFromTheme(
  theme: Record<string, unknown> | undefined | null,
): OptionalMusicConfig {
  const raw = theme?.optionalMusic as Partial<OptionalMusicConfig> | undefined;
  if (raw && raw.enabled === true && (raw.mediaId || raw.url)) {
    return {
      enabled: true,
      mediaId: raw.mediaId,
      url: raw.url,
      durationSeconds: typeof raw.durationSeconds === "number" ? clampNumber(raw.durationSeconds, 5, 25) : 20,
    };
  }
  return { enabled: false };
}

export function createEmptyVisualOverrides(
  templateId: string,
  templateVersion: string,
): VisualOverridesPayload {
  return {
    schemaVersion: 1,
    templateId,
    templateVersion,
    textSlots: {},
    imageSlots: {},
  };
}

export function parseVisualOverridesFromTheme(
  theme: Record<string, unknown> | undefined | null,
  templateId: string,
  templateVersion: string,
): VisualOverridesPayload {
  const raw = theme?.visualOverrides as Partial<VisualOverridesPayload> | undefined;
  if (
    raw &&
    raw.schemaVersion === 1 &&
    raw.templateId === templateId &&
    raw.templateVersion === templateVersion
  ) {
    return {
      schemaVersion: 1,
      templateId,
      templateVersion,
      textSlots: { ...(raw.textSlots ?? {}) },
      imageSlots: { ...(raw.imageSlots ?? {}) },
    };
  }
  return createEmptyVisualOverrides(templateId, templateVersion);
}

export function clampNumber(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.min(max, Math.max(min, val));
}

/**
 * Computes the exact minimum uniform scale factor required so a rotated image element
 * filling a box (boxWidth x boxHeight) completely covers the entire box with ZERO blank gaps.
 * Formula: s_min = max(|cos θ| + (H/W)|sin θ|, |cos θ| + (W/H)|sin θ|).
 * Final applied scale = zoom * s_min.
 */
export function computeCoverScaleForRotation(
  boxWidth: number,
  boxHeight: number,
  zoom: number,
  rotateDeg: number,
): number {
  const safeZoom = clampNumber(zoom, 1, 2);
  const safeRot = clampNumber(rotateDeg, -180, 180);
  if (safeRot === 0 || Math.abs(safeRot) === 180) {
    return safeZoom;
  }
  const w = boxWidth > 0 ? boxWidth : 300;
  const h = boxHeight > 0 ? boxHeight : 400;
  const rad = (Math.abs(safeRot) * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  const minCover = Math.max(c + (h / w) * s, c + (w / h) * s);
  return Number((safeZoom * minCover).toFixed(4));
}

/**
 * Maps screen-space pointer drag (dx, dy) into image-space focal point delta (dPosX, dPosY)
 * taking image rotation into account so dragging always moves the photo in the visual direction.
 */
export function mapRotatedDragDelta(
  dx: number,
  dy: number,
  rotateDeg: number,
): { dxLocal: number; dyLocal: number } {
  const rad = (-clampNumber(rotateDeg, -180, 180) * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  return {
    dxLocal: dx * c - dy * s,
    dyLocal: dx * s + dy * c,
  };
}

export interface EditorHistorySnapshot {
  brideName: string;
  groomName: string;
  story: string;
  visualOverrides: VisualOverridesPayload;
}

export class EditorUndoStack {
  private past: EditorHistorySnapshot[] = [];
  private future: EditorHistorySnapshot[] = [];
  private readonly maxEntries = 30;

  clear(): void {
    this.past = [];
    this.future = [];
  }

  push(snapshot: EditorHistorySnapshot): void {
    this.past.push(structuredClone(snapshot));
    if (this.past.length > this.maxEntries) {
      this.past.shift();
    }
    this.future = [];
  }

  canUndo(): boolean {
    return this.past.length > 0;
  }

  canRedo(): boolean {
    return this.future.length > 0;
  }

  undo(current: EditorHistorySnapshot): EditorHistorySnapshot | null {
    const prev = this.past.pop();
    if (!prev) return null;
    this.future.push(structuredClone(current));
    return structuredClone(prev);
  }

  redo(current: EditorHistorySnapshot): EditorHistorySnapshot | null {
    const next = this.future.pop();
    if (!next) return null;
    this.past.push(structuredClone(current));
    return structuredClone(next);
  }
}
