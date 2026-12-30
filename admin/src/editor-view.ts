import {
  ALLOWED_EDITOR_FONTS,
  ALLOWED_EDITOR_SWATCHES,
  computeCoverScaleForRotation,
  getEditableSchemaForTemplate,
  resolveEffectiveImageSlots,
  type EditableSlotDefinition,
  type EditorFontChoice,
  type EffectiveImageSlotResult,
  type ImageSlotKey,
  type OptionalMusicConfig,
  type TextSlotKey,
  type VisualOverridesPayload,
} from "./editor-schema";
import { esc, formatVnDatetime } from "./format";
import { icons } from "./icons";
import type { WeddingDetailResponse } from "./types";

export interface EditorRenderContext {
  detail: WeddingDetailResponse;
  draft: {
    brideName: string;
    groomName: string;
    story: string;
    templateId: string;
    templateVersion: string;
    visualOverrides: VisualOverridesPayload;
    optionalMusic: OptionalMusicConfig;
  };
  selectedSectionId: string;
  selectedSlotKey: TextSlotKey | ImageSlotKey | null;
  previewWidth: 360 | 390 | 430;
  canUndo: boolean;
  canRedo: boolean;
  locked: boolean;
  canWrite: boolean;
  busy: boolean;
  addingMedia: boolean;
  uploadingFile: boolean;
  uploadingAudio: boolean;
  uploadPreviewUrl: string | null;
  mediaBlobUrlMap: ReadonlyMap<string, string>;
  hasMediaPreviewError: boolean;
}

const FONT_CSS_MAP: Record<EditorFontChoice, string> = {
  condensed: '"Arial Narrow", "Segoe UI", system-ui, sans-serif',
  serif: 'Georgia, "Times New Roman", serif',
  script: '"Brush Script MT", "Segoe Script", Georgia, cursive',
  sans: '"Segoe UI", system-ui, -apple-system, sans-serif',
};

function findSlotDef(
  templateId: string,
  templateVersion: string,
  slotKey: string | null,
): EditableSlotDefinition | null {
  if (!slotKey) return null;
  const schema = getEditableSchemaForTemplate(templateId, templateVersion);
  if (!schema) return null;
  for (const sec of schema.sections) {
    const found = sec.slots.find((s) => s.key === slotKey);
    if (found) return found;
  }
  return null;
}

function getSlotTextValue(
  slotDef: EditableSlotDefinition,
  draft: EditorRenderContext["draft"],
): string {
  if (slotDef.coreField === "groomName") return draft.groomName;
  if (slotDef.coreField === "brideName") return draft.brideName;
  if (slotDef.coreField === "story") return draft.story;
  const ov = draft.visualOverrides.textSlots[slotDef.key as TextSlotKey];
  if (ov?.customText !== undefined) return ov.customText;
  return slotDef.defaultText ?? "";
}

function renderPhotoPreviewBox(
  slotKey: ImageSlotKey,
  label: string,
  selected: boolean,
  effectiveSlot: EffectiveImageSlotResult,
  mediaBlobUrlMap: ReadonlyMap<string, string>,
  hasMediaPreviewError: boolean,
): string {
  const canonicalUrl =
    effectiveSlot.url &&
    (effectiveSlot.url.startsWith("https://") || effectiveSlot.url.startsWith("http://"))
      ? effectiveSlot.url
      : "";
  const isManagedCoreMedia = canonicalUrl.includes("/api/v1/public/media/");
  const displayUrl =
    isManagedCoreMedia && effectiveSlot.mediaId
      ? (mediaBlobUrlMap.get(effectiveSlot.mediaId) ?? "")
      : canonicalUrl;
  const emptyHint =
    effectiveSlot.status === "cleared"
      ? "Đã ẩn ảnh khỏi khung này"
      : isManagedCoreMedia && !displayUrl
        ? hasMediaPreviewError
          ? "Không tải được ảnh xem trước (bấm Thử lại bên trên)"
          : "Đang tải ảnh xem trước..."
        : "Chưa có ảnh công khai (không dùng ảnh demo)";
  return `
    <div
      class="ed-photo-box editor-clickable ${selected ? "is-selected" : ""}"
      data-editor-slot="${esc(slotKey)}"
      data-editor-kind="image"
      data-ed-slot-status="${esc(effectiveSlot.status)}"
      data-ed-canonical-url="${esc(canonicalUrl)}"
      tabindex="0"
      role="button"
      aria-label="Chọn khung ảnh ${esc(label)}"
    >
      ${
        displayUrl
          ? `<img class="ed-photo-img" data-ed-img-slot="${esc(slotKey)}" data-ed-canonical-src="${esc(canonicalUrl)}" src="${esc(displayUrl)}" alt="${esc(effectiveSlot.alt || label)}" draggable="false" />`
          : `<div class="ed-photo-empty"><span>${esc(slotKey)}</span><small>${esc(emptyHint)}</small></div>`
      }
    </div>
  `;
}

export function renderVisualEditorTab(ctx: EditorRenderContext): string {
  const { detail, draft, selectedSectionId, selectedSlotKey, previewWidth, locked, canWrite, busy } = ctx;
  const schema = getEditableSchemaForTemplate(draft.templateId, draft.templateVersion);

  if (!schema) {
    return `
      <div class="card">
        <h3>Trình chỉnh sửa thiệp trực quan</h3>
        <div class="banner banner-warn">
          Mẫu <strong>${esc(draft.templateId)} (v${esc(draft.templateVersion)})</strong> chưa có schema chỉnh sửa trực quan.
          Hãy chọn mẫu <strong>WB-05 · Noir Editorial (V14)</strong> trong tab <strong>Giao diện</strong> hoặc mục <strong>Liên kết mẫu thiệp</strong>.
        </div>
      </div>
    `;
  }

  const dis = locked || !canWrite || busy ? "disabled" : "";
  const activeSlot = findSlotDef(draft.templateId, draft.templateVersion, selectedSlotKey);
  const activeSection = schema.sections.find((s) => s.id === selectedSectionId) ?? schema.sections[0]!;
  const vo = draft.visualOverrides;
  const publicMedia = detail.media.filter(
    (m) => m.visibility === "public" && !m.object_key.startsWith("audio-"),
  );
  const effectiveSlots = resolveEffectiveImageSlots(publicMedia, vo.imageSlots);
  const isChampagneV18 = draft.templateId === "champagne-paper" && draft.templateVersion === "18.0";

  const groomUpper = (draft.groomName || "CHÚ RỂ").trim().toUpperCase();
  const brideUpper = (draft.brideName || "CÔ DÂU").trim().toUpperCase();
  const groomDisplay = (draft.groomName || "Chú rể").trim();
  const brideDisplay = (draft.brideName || "Cô dâu").trim();
  const pairUpper = `${groomUpper} & ${brideUpper}`;
  const firstEvent = detail.events[0] ?? null;

  const namesHeadlineText =
    vo.textSlots["names.headline"]?.customText ?? "KÍNH MỜI BẠN!";
  const heroCopyText =
    vo.textSlots["hero.copy"]?.customText ?? "Từ hôm nay,\nmình cùng nhau\nđi hết tháng năm.";
  const storyText =
    draft.story.trim() ||
    "Chúng mình trân trọng kính mời bạn đến dự lễ cưới và cùng sẻ chia khoảnh khắc trọng đại.";
  const dressCopyText =
    vo.textSlots["dress.copy"]?.customText ??
    "Sự hiện diện của bạn là niềm vui của chúng mình. Hãy chọn trang phục theo những tông màu nhẹ nhàng này nếu thuận tiện.";
  const footerCopyText =
    vo.textSlots["footer.copy"]?.customText ??
    "Trân trọng kính mời bạn đến chung vui cùng chúng mình trong ngày trọng đại.";

  return `
    <div class="editor-shell">
      <!-- LEFT COLUMN: Section list + Undo/Redo + Reset -->
      <aside class="editor-col-left card">
        <div class="ed-left-head">
          <h3 class="ed-col-title">Danh sách khối</h3>
          <div class="ed-history-row">
            <button type="button" class="btn btn-sm" id="btn-editor-undo" ${dis || !ctx.canUndo ? "disabled" : ""} title="Hoàn tác">↩ Hoàn tác</button>
            <button type="button" class="btn btn-sm" id="btn-editor-redo" ${dis || !ctx.canRedo ? "disabled" : ""} title="Làm lại">↪ Làm lại</button>
          </div>
        </div>

        <div class="ed-section-list">
          ${schema.sections
            .map(
              (sec) => `
                <div class="ed-section-group">
                  <button
                    type="button"
                    class="ed-sec-btn ${selectedSectionId === sec.id ? "active" : ""}"
                    data-editor-section="${esc(sec.id)}"
                  >
                    <span>${esc(sec.label)}</span>
                    ${!sec.editable ? `<span class="ed-readonly-tag">Từ Core</span>` : ""}
                  </button>
                  ${
                    sec.slots.length > 0
                      ? `
                        <div class="ed-slot-sublist">
                          ${sec.slots
                            .map(
                              (sl) => `
                                <button
                                  type="button"
                                  class="ed-slot-btn ${selectedSlotKey === sl.key ? "active" : ""}"
                                  data-editor-slot="${esc(sl.key)}"
                                  data-editor-section="${esc(sec.id)}"
                                >
                                  <span class="ed-slot-kind">${sl.kind === "image" ? "Ảnh" : "Chữ"}</span>
                                  <span>${esc(sl.label)}</span>
                                </button>
                              `,
                            )
                            .join("")}
                        </div>
                      `
                      : ""
                  }
                </div>
              `,
            )
            .join("")}
        </div>

        <div class="ed-left-footer">
          <button type="button" class="btn btn-sm w-full" id="btn-editor-reset-all" ${dis}>
            Khôi phục mặc định mẫu
          </button>
        </div>
      </aside>

      <!-- CENTER COLUMN: Authenticated Phone Preview (360 / 390 / 430px) -->
      <section class="editor-col-center">
        <div class="ed-preview-toolbar">
          <div class="ed-width-group" role="group" aria-label="Khổ màn hình điện thoại">
            <button type="button" class="btn btn-sm ${previewWidth === 360 ? "btn-navy" : ""}" data-preview-width="360">360px</button>
            <button type="button" class="btn btn-sm ${previewWidth === 390 ? "btn-navy" : ""}" data-preview-width="390">390px</button>
            <button type="button" class="btn btn-sm ${previewWidth === 430 ? "btn-navy" : ""}" data-preview-width="430">430px</button>
          </div>
          <div class="actions-row">
            ${
              ctx.hasMediaPreviewError
                ? `<button type="button" class="btn btn-sm" id="btn-editor-retry-media">↻ Thử tải lại ảnh</button>`
                : `<span class="muted">Bấm trực tiếp vào chữ hoặc ảnh để chỉnh sửa</span>`
            }
          </div>
        </div>

        <div class="ed-phone-viewport">
          <div class="ed-phone-frame ed-w-${previewWidth}" id="editor-phone-frame">
            ${
              isChampagneV18
                ? `
                  <!-- Champagne Paper V18 Preview -->
                  <div class="ed-wb-marquee">CHAMPAGNE PAPER V18 · ${esc(groomDisplay)} &amp; ${esc(brideDisplay)}</div>

                  <div class="ed-wb-hero" data-ed-block="hero">
                    <div class="ed-wb-save"><span>LỄ</span><span>THÀNH</span><span>HÔN</span></div>
                    ${renderPhotoPreviewBox("hero.photo", "Ảnh cưới chính", selectedSlotKey === "hero.photo", effectiveSlots["hero.photo"], ctx.mediaBlobUrlMap, ctx.hasMediaPreviewError)}
                    <p
                      class="ed-wb-body editor-clickable ${selectedSlotKey === "hero.copy" ? "is-selected" : ""}"
                      data-editor-slot="hero.copy"
                      data-ed-text-slot="hero.copy"
                      tabindex="0"
                      role="button"
                      style="white-space:pre-line;margin-top:10px;font-style:italic"
                    >${esc(heroCopyText)}</p>
                    <div class="ed-wb-date-footer">
                      <span>${firstEvent ? esc(formatVnDatetime(firstEvent.local_datetime)) : "Chưa có lịch sự kiện"}</span>
                      <span>${draft.optionalMusic.enabled ? "♪ 20s" : "Im lặng"}</span>
                    </div>
                  </div>

                  <div class="ed-wb-section" data-ed-block="welcome">
                    <div class="ed-wb-heading">LỄ THÀNH HÔN</div>
                    <div class="ed-wb-portrait-stack">
                      <div
                        class="ed-wb-name-top editor-clickable ${selectedSlotKey === "couple.groom" ? "is-selected" : ""}"
                        data-editor-slot="couple.groom"
                        data-ed-text-slot="couple.groom"
                        tabindex="0"
                        role="button"
                      >${esc(groomDisplay)}</div>
                      <div class="muted">&amp;</div>
                      <div
                        class="ed-wb-name-bottom editor-clickable ${selectedSlotKey === "couple.bride" ? "is-selected" : ""}"
                        data-editor-slot="couple.bride"
                        data-ed-text-slot="couple.bride"
                        tabindex="0"
                        role="button"
                      >${esc(brideDisplay)}</div>
                    </div>
                    <p
                      class="ed-wb-body editor-clickable ${selectedSlotKey === "welcome.copy" ? "is-selected" : ""}"
                      data-editor-slot="welcome.copy"
                      data-ed-text-slot="welcome.copy"
                      tabindex="0"
                      role="button"
                      style="margin-top:10px"
                    >${esc(storyText)}</p>
                  </div>

                  <div class="ed-wb-section" data-ed-block="venue">
                    <div class="ed-wb-heading">ĐỊA ĐIỂM &amp; LỊCH TRÌNH (${detail.events.length} SỰ KIỆN)</div>
                    ${renderPhotoPreviewBox("venue.photo", "Ảnh nền địa điểm (tùy chọn)", selectedSlotKey === "venue.photo", effectiveSlots["venue.photo"], ctx.mediaBlobUrlMap, ctx.hasMediaPreviewError)}
                    ${
                      detail.events.length === 0
                        ? `<div class="muted" style="margin-top:8px">Chưa có sự kiện. Thêm trong tab Lịch cưới &amp; địa điểm.</div>`
                        : detail.events
                            .map(
                              (ev) => `
                                <div class="ed-wb-event-row">
                                  <strong>${esc(ev.title)} — ${esc(ev.venue)}</strong>
                                  <div>${esc(ev.address)} · ${esc(formatVnDatetime(ev.local_datetime))}</div>
                                </div>
                              `,
                            )
                            .join("")
                    }
                  </div>

                  <div class="ed-wb-section" data-ed-block="dress">
                    <div class="ed-wb-heading">SẮC MÀU NGÀY CƯỚI</div>
                    <p
                      class="ed-wb-body editor-clickable ${selectedSlotKey === "dress.copy" ? "is-selected" : ""}"
                      data-editor-slot="dress.copy"
                      data-ed-text-slot="dress.copy"
                      tabindex="0"
                      role="button"
                    >${esc(dressCopyText)}</p>
                    <div class="ed-wb-swatches">
                      <span class="ed-sw-sand"></span>
                      <span class="ed-sw-brown"></span>
                      <span class="ed-sw-ink"></span>
                    </div>
                  </div>

                  <div class="ed-wb-footer" data-ed-block="footer">
                    <p
                      class="ed-wb-body editor-clickable ${selectedSlotKey === "footer.copy" ? "is-selected" : ""}"
                      data-editor-slot="footer.copy"
                      data-ed-text-slot="footer.copy"
                      tabindex="0"
                      role="button"
                    >${esc(footerCopyText)}</p>
                    <strong data-ed-champagne-sign>${esc(groomDisplay)} &amp; ${esc(brideDisplay)}</strong>
                  </div>
                `
                : `
                  <div class="ed-wb-marquee">${esc(pairUpper)} · ${esc(pairUpper)}</div>

                  <!-- Hero Block -->
                  <div class="ed-wb-hero" data-ed-block="hero">
                    <div class="ed-wb-save"><span>SAVE</span><span>THE</span><span>DATE</span></div>
                    <div class="ed-wb-portrait-stack">
                      <div
                        class="ed-wb-name-top editor-clickable ${selectedSlotKey === "hero.groom" ? "is-selected" : ""}"
                        data-editor-slot="hero.groom"
                        data-ed-text-slot="hero.groom"
                        tabindex="0"
                        role="button"
                      >${esc(groomUpper)}</div>
                      ${renderPhotoPreviewBox("hero", "Ảnh chính cặp đôi", selectedSlotKey === "hero", effectiveSlots.hero, ctx.mediaBlobUrlMap, ctx.hasMediaPreviewError)}
                      <div
                        class="ed-wb-name-bottom editor-clickable ${selectedSlotKey === "hero.bride" ? "is-selected" : ""}"
                        data-editor-slot="hero.bride"
                        data-ed-text-slot="hero.bride"
                        tabindex="0"
                        role="button"
                      >${esc(brideUpper)}</div>
                    </div>
                    <div class="ed-wb-date-footer">
                      <span>${firstEvent ? esc(formatVnDatetime(firstEvent.local_datetime)) : "Chưa có lịch sự kiện"}</span>
                      <span>↓</span>
                    </div>
                  </div>

                  <!-- Names Oval Block -->
                  <div class="ed-wb-oval" data-ed-block="names">
                    <div
                      class="ed-wb-oval-headline editor-clickable ${selectedSlotKey === "names.headline" ? "is-selected" : ""}"
                      data-editor-slot="names.headline"
                      data-ed-text-slot="names.headline"
                      tabindex="0"
                      role="button"
                    >${esc(namesHeadlineText)}</div>
                    <p
                      class="ed-wb-oval-story editor-clickable ${selectedSlotKey === "names.story" ? "is-selected" : ""}"
                      data-editor-slot="names.story"
                      data-ed-text-slot="names.story"
                      tabindex="0"
                      role="button"
                    >${esc(storyText)}</p>
                    <div class="ed-wb-oval-couple">${esc(groomUpper)} <i>&amp;</i> ${esc(brideUpper)}</div>
                  </div>

                  <!-- Venue / Events Read-only Block -->
                  <div class="ed-wb-section" data-ed-block="venue">
                    <div class="ed-wb-heading">ĐỊA ĐIỂM (${detail.events.length} SỰ KIỆN)</div>
                    ${
                      detail.events.length === 0
                        ? `<div class="muted">Chưa có sự kiện. Thêm trong tab Lịch cưới &amp; địa điểm.</div>`
                        : detail.events
                            .map(
                              (ev) => `
                                <div class="ed-wb-event-row">
                                  <strong>${esc(ev.title)} — ${esc(ev.venue)}</strong>
                                  <div>${esc(ev.address)} · ${esc(formatVnDatetime(ev.local_datetime))}</div>
                                </div>
                              `,
                            )
                            .join("")
                    }
                  </div>

                  <!-- Arch Photo Block -->
                  <div class="ed-wb-section" data-ed-block="arch">
                    <div class="ed-wb-heading">ẢNH VÒM (ARCH)</div>
                    ${renderPhotoPreviewBox("arch", "Ảnh vòm cặp đôi", selectedSlotKey === "arch", effectiveSlots.arch, ctx.mediaBlobUrlMap, ctx.hasMediaPreviewError)}
                  </div>

                  <!-- Dress Code Block -->
                  <div class="ed-wb-section" data-ed-block="dress">
                    <div class="ed-wb-heading">DRESS CODE</div>
                    <p
                      class="ed-wb-body editor-clickable ${selectedSlotKey === "dress.copy" ? "is-selected" : ""}"
                      data-editor-slot="dress.copy"
                      data-ed-text-slot="dress.copy"
                      tabindex="0"
                      role="button"
                    >${esc(dressCopyText)}</p>
                    <div class="ed-wb-swatches">
                      <span class="ed-sw-ink"></span>
                      <span class="ed-sw-brown"></span>
                      <span class="ed-sw-sand"></span>
                    </div>
                  </div>

                  <!-- Album 4 Slots -->
                  <div class="ed-wb-section" data-ed-block="album">
                    <div class="ed-wb-heading">ALBUM CƯỚI (4 KHUNG)</div>
                    <div class="ed-wb-album-grid">
                      ${(["gallery-1", "gallery-2", "gallery-3", "gallery-4"] as ImageSlotKey[])
                        .map((k, idx) => renderPhotoPreviewBox(k, `Ảnh album ${idx + 1}`, selectedSlotKey === k, effectiveSlots[k], ctx.mediaBlobUrlMap, ctx.hasMediaPreviewError))
                        .join("")}
                    </div>
                  </div>

                  <!-- Footer -->
                  <div class="ed-wb-footer" data-ed-block="footer">
                    <strong>${esc(pairUpper)}</strong>
                    <p
                      class="ed-wb-body editor-clickable ${selectedSlotKey === "footer.copy" ? "is-selected" : ""}"
                      data-editor-slot="footer.copy"
                      data-ed-text-slot="footer.copy"
                      tabindex="0"
                      role="button"
                    >${esc(footerCopyText)}</p>
                  </div>
                `
            }
          </div>
        </div>
      </section>

      <!-- RIGHT COLUMN: Property Inspector -->
      <aside class="editor-col-right card">
        <h3 class="ed-col-title">Thuộc tính vùng đang chọn</h3>
        ${
          !activeSlot
            ? `
              <div class="banner banner-info">
                <strong>${esc(activeSection.label)}</strong>
                <div style="margin-top:6px">${esc(activeSection.note ?? "Hãy chọn một vùng chữ hoặc khung ảnh ở bên trái hoặc bấm trực tiếp trên khung xem trước điện thoại.")}</div>
              </div>
              ${
                activeSection.id === "music"
                  ? `
                    <div class="ed-status-pill">${draft.optionalMusic.enabled ? "Đã bật nhạc nền riêng (phát 1 lần 20 giây sau khi xé mở hết)" : "Mặc định im lặng (không có bản ghi âm đi kèm)"}</div>
                    <label class="btn btn-navy w-full file-label-btn ${dis || ctx.uploadingAudio ? "is-disabled" : ""}" style="margin-bottom:10px">
                      ${icons.upload()} <span>${ctx.uploadingAudio ? "Đang tải file nhạc..." : "Tải nhạc có bản quyền (MP3/M4A/OGG/WAV · ≤ 1 MB)"}</span>
                      <input id="ed-upload-audio" class="sr-file-input" type="file" accept="audio/mpeg,audio/mp4,audio/ogg,audio/wav,.mp3,.m4a,.ogg,.wav" ${dis || ctx.uploadingAudio ? "disabled" : ""} />
                    </label>
                    ${
                      draft.optionalMusic.enabled
                        ? `<button type="button" class="btn w-full" id="btn-editor-disable-music" ${dis}>Tắt nhạc (về mặc định im lặng)</button>`
                        : ""
                    }
                  `
                  : activeSection.id === "calendar" || activeSection.id === "venue"
                    ? `<button type="button" class="btn btn-navy w-full" id="btn-editor-goto-schedule">${icons.calendar()} <span>Mở tab Lịch cưới &amp; địa điểm</span></button>`
                    : ""
              }
            `
            : activeSlot.kind === "text"
              ? renderTextInspector(activeSlot, draft, dis)
              : renderImageInspector(
                  activeSlot,
                  detail,
                  effectiveSlots[activeSlot.key as ImageSlotKey],
                  dis,
                  ctx.addingMedia,
                  ctx.uploadingFile,
                  ctx.uploadPreviewUrl,
                )
        }
      </aside>
    </div>
  `;
}

function renderTextInspector(
  slotDef: EditableSlotDefinition,
  draft: EditorRenderContext["draft"],
  dis: string,
): string {
  const key = slotDef.key as TextSlotKey;
  const ov = draft.visualOverrides.textSlots[key] ?? {};
  const textVal = getSlotTextValue(slotDef, draft);
  const fontVal = ov.fontFamily ?? slotDef.defaultFont ?? "condensed";
  const scaleVal = ov.fontSizeScale ?? 1;
  const colorVal = ov.color ?? slotDef.defaultColor ?? "#252120";
  const alignVal = ov.align ?? slotDef.defaultAlign ?? "center";
  const offX = ov.offsetX ?? 0;
  const offY = ov.offsetY ?? 0;

  return `
    <div class="ed-prop-badge">Vùng chữ · <span class="mono">${esc(key)}</span></div>
    <div class="field">
      <label for="ed-text-value">${esc(slotDef.label)}</label>
      ${
        slotDef.coreField === "story" || key === "hero.copy" || key === "dress.copy" || key === "footer.copy"
          ? `<textarea id="ed-text-value" class="textarea" rows="3" maxlength="400" ${dis}>${esc(textVal)}</textarea>`
          : `<input id="ed-text-value" class="input" type="text" maxlength="120" value="${esc(textVal)}" ${dis} />`
      }
      ${
        slotDef.coreField
          ? `<div class="muted" style="margin-top:4px">Đồng bộ 1 nguồn duy nhất với dữ liệu Core — sửa tại đây tự cập nhật toàn bộ thiệp.</div>`
          : ""
      }
    </div>

    <div class="field">
      <label for="ed-font-family">Kiểu chữ (hỗ trợ đầy đủ dấu tiếng Việt)</label>
      <select id="ed-font-family" class="select" ${dis}>
        ${ALLOWED_EDITOR_FONTS.map(
          (f) => `<option value="${f.value}" ${fontVal === f.value ? "selected" : ""}>${esc(f.label)}</option>`,
        ).join("")}
      </select>
    </div>

    <div class="field">
      <label for="ed-font-scale">Cỡ chữ (${Math.round(scaleVal * 100)}% — giới hạn 75%–135%)</label>
      <input id="ed-font-scale" type="range" min="0.75" max="1.35" step="0.05" value="${scaleVal}" class="ed-range" ${dis} />
    </div>

    <div class="field">
      <label>Màu chữ (<span class="mono">${esc(colorVal)}</span>)</label>
      <div class="ed-swatch-row">
        ${ALLOWED_EDITOR_SWATCHES.map(
          (hex) =>
            `<button type="button" class="ed-swatch-btn ${colorVal.toUpperCase() === hex.toUpperCase() ? "active" : ""}" data-ed-color="${hex}" aria-label="Chọn màu ${hex}" ${dis}></button>`,
        ).join("")}
      </div>
    </div>

    <div class="field">
      <label>Căn lề</label>
      <div class="actions-row">
        <button type="button" class="btn btn-sm ${alignVal === "left" ? "btn-navy" : ""}" data-ed-align="left" ${dis}>Trái</button>
        <button type="button" class="btn btn-sm ${alignVal === "center" ? "btn-navy" : ""}" data-ed-align="center" ${dis}>Giữa</button>
        <button type="button" class="btn btn-sm ${alignVal === "right" ? "btn-navy" : ""}" data-ed-align="right" ${dis}>Phải</button>
      </div>
    </div>

    <div class="form-grid-2">
      <div class="field">
        <label for="ed-off-x">Dịch ngang (${offX}px)</label>
        <input id="ed-off-x" type="range" min="-24" max="24" step="2" value="${offX}" class="ed-range" ${dis} />
      </div>
      <div class="field">
        <label for="ed-off-y">Dịch dọc (${offY}px)</label>
        <input id="ed-off-y" type="range" min="-24" max="24" step="2" value="${offY}" class="ed-range" ${dis} />
      </div>
    </div>

    <button type="button" class="btn w-full" id="btn-editor-reset-slot" ${dis}>
      Khôi phục vùng này
    </button>
  `;
}

function renderImageInspector(
  slotDef: EditableSlotDefinition,
  detail: WeddingDetailResponse,
  effectiveSlot: EffectiveImageSlotResult,
  dis: string,
  addingMedia: boolean,
  uploadingFile: boolean,
  uploadPreviewUrl: string | null,
): string {
  const key = slotDef.key as ImageSlotKey;
  const posX = effectiveSlot.posX;
  const posY = effectiveSlot.posY;
  const zoom = effectiveSlot.zoom;
  const rotate = effectiveSlot.rotate;
  const publicMedia = detail.media.filter(
    (m) => m.visibility === "public" && !m.object_key.startsWith("audio-"),
  );

  const statusText =
    effectiveSlot.status === "default"
      ? "Mặc định từ kho ảnh (khớp link khách)"
      : effectiveSlot.status === "selected"
        ? "Đã chọn riêng cho khung này"
        : effectiveSlot.status === "cleared"
          ? "Đã ẩn ảnh khỏi khung này"
          : "Chưa có ảnh công khai";

  return `
    <div class="ed-prop-badge">Khung ảnh · <span class="mono">${esc(key)}</span></div>
    <div class="ed-status-pill" data-ed-inspector-status="${esc(effectiveSlot.status)}">${esc(statusText)}</div>

    <div class="field">
      <label for="ed-img-select">Chọn từ kho ảnh của thiệp này (${publicMedia.length} ảnh)</label>
      <select id="ed-img-select" class="select" ${dis}>
        <option value="__default__" ${effectiveSlot.status === "default" || effectiveSlot.status === "empty" ? "selected" : ""}>— Theo thứ tự mặc định của kho ảnh —</option>
        <option value="__cleared__" ${effectiveSlot.status === "cleared" ? "selected" : ""}>— Ẩn ảnh khỏi khung này —</option>
        ${publicMedia
          .map(
            (m) =>
              `<option value="${esc(m.id)}" ${effectiveSlot.status === "selected" && (effectiveSlot.mediaId === m.id || effectiveSlot.url === m.url) ? "selected" : ""}>${esc(m.alt || m.object_key)}</option>`,
          )
          .join("")}
      </select>
    </div>

    <div class="field">
      <label for="ed-img-zoom">Phóng to / Crop (${zoom.toFixed(2)}× — không kéo méo)</label>
      <input id="ed-img-zoom" type="range" min="1" max="2" step="0.05" value="${zoom}" class="ed-range" ${dis} />
    </div>

    <div class="form-grid-2">
      <div class="field">
        <label for="ed-img-posx">Điểm nhìn ngang (${posX}%)</label>
        <input id="ed-img-posx" type="range" min="0" max="100" step="5" value="${posX}" class="ed-range" ${dis} />
      </div>
      <div class="field">
        <label for="ed-img-posy">Điểm nhìn dọc (${posY}%)</label>
        <input id="ed-img-posy" type="range" min="0" max="100" step="5" value="${posY}" class="ed-range" ${dis} />
      </div>
    </div>

    <div class="field">
      <label for="ed-img-rotate">Xoay ảnh (${rotate}° — giới hạn -180° đến 180°)</label>
      <input id="ed-img-rotate" type="range" min="-180" max="180" step="5" value="${rotate}" class="ed-range" ${dis} />
      <div class="actions-row" style="margin-top:6px">
        <button type="button" class="btn btn-sm" data-ed-rotate="-90" ${dis}>↺ -90°</button>
        <button type="button" class="btn btn-sm" data-ed-rotate="0" ${dis}>0°</button>
        <button type="button" class="btn btn-sm" data-ed-rotate="90" ${dis}>↻ +90°</button>
      </div>
    </div>
    <div class="ed-paste-hint">Mẹo: Kéo trực tiếp trong khung ảnh đang chọn để căn vị trí · Bấm <strong>Ctrl+V</strong> để dán ảnh từ clipboard · Ảnh &gt; 512 KB sẽ tự nén giữ đúng tỷ lệ.</div>

    <div class="actions-row" style="margin-bottom:14px">
      <button type="button" class="btn btn-sm" id="btn-editor-clear-img" ${dis || effectiveSlot.status === "cleared" || effectiveSlot.status === "empty" ? "disabled" : ""}>Xóa ảnh khỏi khung</button>
      <button type="button" class="btn btn-sm" id="btn-editor-reset-slot" ${dis}>Khôi phục khung</button>
    </div>

    <div class="ed-divider"></div>
    <div class="field">
      <label for="ed-upload-alt">Tải ảnh trực tiếp từ máy (JPG / PNG / WebP · tối đa 512 KB)</label>
      <input id="ed-upload-alt" class="input" type="text" maxlength="160" placeholder="Mô tả ảnh (tùy chọn)..." ${dis || uploadingFile ? "disabled" : ""} />
    </div>
    ${
      uploadPreviewUrl
        ? `<div class="ed-upload-preview-wrap"><img class="ed-upload-thumb" src="${esc(uploadPreviewUrl)}" alt="Xem trước ảnh đang tải lên" /></div>`
        : ""
    }
    <label class="btn btn-navy w-full file-label-btn ${dis || uploadingFile ? "is-disabled" : ""}">
      ${icons.upload()} <span>${uploadingFile ? "Đang tải ảnh lên..." : "Chọn ảnh từ máy & gắn vào khung này"}</span>
      <input id="ed-upload-file" class="sr-file-input" type="file" accept="image/jpeg,image/png,image/webp" ${dis || uploadingFile ? "disabled" : ""} />
    </label>

    <div class="ed-divider"></div>
    <form id="editor-add-media-form">
      <div class="field">
        <label for="ed-new-media-url">Hoặc thêm ảnh bằng đường dẫn HTTPS</label>
        <input id="ed-new-media-url" class="input" type="url" required placeholder="https://..." ${dis} />
      </div>
      <div class="field">
        <label for="ed-new-media-alt">Mô tả ảnh (alt)</label>
        <input id="ed-new-media-alt" class="input" type="text" maxlength="160" placeholder="Ảnh cặp đôi..." ${dis} />
      </div>
      <button type="submit" class="btn w-full" ${dis || addingMedia ? "disabled" : ""}>
        ${addingMedia ? "Đang lưu ảnh..." : "Thêm link ảnh vào kho & gắn khung"}
      </button>
    </form>
  `;
}

/**
 * Applies live Visual Editor styles via CSSOM (100% CSP `style-src 'self'` safe, zero inline HTML style attributes).
 */
export function applyEditorPreviewStyles(overrides: VisualOverridesPayload): void {
  // Color swatch buttons in inspector
  document.querySelectorAll<HTMLElement>("[data-ed-color]").forEach((btn) => {
    const hex = btn.dataset.edColor;
    if (hex) btn.style.backgroundColor = hex;
  });

  // Text slots in phone preview
  document.querySelectorAll<HTMLElement>("[data-ed-text-slot]").forEach((el) => {
    const key = el.dataset.edTextSlot as TextSlotKey | undefined;
    if (!key) return;
    const ov = overrides.textSlots[key];
    el.style.fontFamily = ov?.fontFamily ? FONT_CSS_MAP[ov.fontFamily] : "";
    el.style.color = ov?.color ?? "";
    el.style.textAlign = ov?.align ?? "";
    const scale = ov?.fontSizeScale ?? 1;
    const ox = ov?.offsetX ?? 0;
    const oy = ov?.offsetY ?? 0;
    if (scale !== 1 || ox !== 0 || oy !== 0) {
      el.style.transform = `translate(${ox}px, ${oy}px) scale(${scale})`;
    } else {
      el.style.transform = "";
    }
  });

  // Image slots in phone preview (object-fit: cover + focal point + rotation-compensated cover scale, zero gaps/distortion)
  document.querySelectorAll<HTMLImageElement>("[data-ed-img-slot]").forEach((img) => {
    const key = img.dataset.edImgSlot as ImageSlotKey | undefined;
    if (!key) return;
    const ov = overrides.imageSlots[key];
    const px = ov?.posX ?? 50;
    const py = ov?.posY ?? 50;
    const zoom = ov?.zoom ?? 1;
    const rotate = ov?.rotate ?? 0;
    const box = img.parentElement;
    const boxW = box?.clientWidth || 300;
    const boxH = box?.clientHeight || 400;
    const effectiveScale = computeCoverScaleForRotation(boxW, boxH, zoom, rotate);
    img.style.objectPosition = `${px}% ${py}%`;
    const parts: string[] = [];
    if (effectiveScale !== 1) parts.push(`scale(${effectiveScale})`);
    if (rotate !== 0) parts.push(`rotate(${rotate}deg)`);
    img.style.transform = parts.join(" ");
  });
}
