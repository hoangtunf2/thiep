export type EditorFontChoice = "condensed" | "serif" | "sans";
export type EditorTextAlign = "left" | "center" | "right";

export type TextSlotKey =
  | "hero.groom"
  | "hero.bride"
  | "hero.save"
  | "names.headline"
  | "names.story"
  | "dress.copy"
  | "footer.copy";

export type ImageSlotKey =
  | "hero"
  | "arch"
  | "gallery-1"
  | "gallery-2"
  | "gallery-3"
  | "gallery-4";

export interface TextSlotOverride {
  fontFamily?: EditorFontChoice;
  fontSizeScale?: number;
  color?: string;
  align?: EditorTextAlign;
  offsetX?: number;
  offsetY?: number;
  customText?: string;
}

export interface ImageSlotOverride {
  url?: string;
  alt?: string;
  posX?: number;
  posY?: number;
  zoom?: number;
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

export function getEditableSchemaForTemplate(
  templateId: string,
  templateVersion: string,
): TemplateEditableSchema | null {
  if (templateId === "noir-editorial" && templateVersion === "14.0") {
    return WB05_V14_EDITABLE_SCHEMA;
  }
  return null;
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
