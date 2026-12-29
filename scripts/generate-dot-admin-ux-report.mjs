import fs from "node:fs";
import path from "node:path";
import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";

const CODE_SHA = "46d39db";
const WORKER_VERSION = "a803164a-9180-4adc-b58c-1ad4a083b7e2";
const BORDER_COLOR = "CBD5E1";
const PRIMARY_HEX = "9F1239";
const NAVY_HEX = "1E293B";
const ACCENT_BG = "FFF1F2";
const PASS_HEX = "15803D";

function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 210, after: 85 },
    children: [new TextRun({ text, bold: true, size: 24, color: PRIMARY_HEX, font: "Segoe UI" })],
  });
}

function p(text, opts) {
  return new Paragraph({
    spacing: { after: 70 },
    children: [
      new TextRun({
        text,
        bold: opts?.bold,
        italics: opts?.italic,
        color: opts?.color ?? NAVY_HEX,
        size: 18,
        font: "Segoe UI",
      }),
    ],
  });
}

function bullet(lead, detail) {
  return new Paragraph({
    bullet: { level: 0 },
    spacing: { after: 50 },
    children: [
      new TextRun({ text: lead, bold: true, size: 18, color: "0F172A", font: "Segoe UI" }),
      new TextRun({ text: detail, size: 18, color: "334155", font: "Segoe UI" }),
    ],
  });
}

function cell(text, opts) {
  return new TableCell({
    shading: opts?.fill ? { type: ShadingType.CLEAR, color: "auto", fill: opts.fill } : undefined,
    margins: { top: 75, bottom: 75, left: 105, right: 105 },
    children: [
      new Paragraph({
        spacing: { after: 0 },
        children: [
          new TextRun({
            text,
            bold: opts?.bold,
            color: opts?.color ?? NAVY_HEX,
            size: 17,
            font: "Segoe UI",
          }),
        ],
      }),
    ],
  });
}

function makeTable(headers, rows) {
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 1, color: BORDER_COLOR },
      bottom: { style: BorderStyle.SINGLE, size: 1, color: BORDER_COLOR },
      left: { style: BorderStyle.SINGLE, size: 1, color: BORDER_COLOR },
      right: { style: BorderStyle.SINGLE, size: 1, color: BORDER_COLOR },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: BORDER_COLOR },
      insideVertical: { style: BorderStyle.SINGLE, size: 1, color: BORDER_COLOR },
    },
    rows: [
      new TableRow({
        tableHeader: true,
        children: headers.map((h) => cell(h, { bold: true, fill: ACCENT_BG, color: PRIMARY_HEX })),
      }),
      ...rows.map((r) => new TableRow({ children: r.map((v, i) => cell(v, { bold: i === 0 })) })),
    ],
  });
}

const doc = new Document({
  sections: [
    {
      children: [
        new Paragraph({
          alignment: AlignmentType.LEFT,
          spacing: { after: 60 },
          children: [
            new TextRun({
              text: "BÁO CÁO BÀN GIAO (VÒNG 3) — ĐÓNG P0/1 & P1 WEDDING ADMIN V1",
              bold: true,
              size: 28,
              color: PRIMARY_HEX,
              font: "Segoe UI",
            }),
          ],
        }),
        p("Giữ nguyên 100% thiết kế Desktop đã duyệt & Core API C5 — Chỉ sửa 2 lỗi nghiệp vụ frontend từ Review R2", {
          italic: true,
          color: "475569",
        }),

        h1("1. Thông tin bản bàn giao"),
        makeTable(
          ["Hạng mục", "Giá trị xác nhận"],
          [
            ["Repository duy nhất", "https://github.com/hoangtunf2/thiep.git (không push backup, không merge main)"],
            ["Nhánh Git", "feat/admin-v1-ux-polish"],
            ["Code Commit SHA", CODE_SHA],
            ["Live Admin Preview", `https://wedding-admin-preview.wedding-core.workers.dev (Version ${WORKER_VERSION})`],
            ["Bundle Live JS / CSS", "index-DC0Jf4iw.js (108.88 kB) · index-FaqXbfwX.css (19.74 kB — không đổi CSS)"],
            ["Core API Preview", "https://wedding-core-preview.wedding-core.workers.dev (giữ nguyên 100%, 0 thay đổi)"],
          ],
        ),

        h1("2. Chi tiết khắc phục 2 lỗi nghiệp vụ từ Review R2"),
        makeTable(
          ["Lỗi", "Biện pháp khắc phục (46d39db)"],
          [
            [
              "P0/1 — Bảo toàn bản nháp mới khi đang phát hành",
              "Khóa ô nhập trong renderCoupleTab & renderAppearanceTab khi savingDraft || publishingWedding. Đồng thời nâng cấp executePublishWeddingGuarded kiểm tra hasNewerEditsAfterPublish theo draftMutationVersion sau deferred publish ACK; openWeddingDetail(..., { preserveDirtyDraft }) chỉ cập nhật metadata thiệp mà không ghi đè editDraft/hasUnsavedChanges và không tự động phát hành bản mới.",
            ],
            [
              "P1 — Ngữ nghĩa thống kê Phản hồi & Giữ phân trang khi trang lọc rỗng",
              "Thêm computeResponseMetrics tổng hợp toàn thiệp từ summaryByEvent với đơn vị rõ 'lượt' (theo buổi) và 'người dự tiệc', hiển thị bảng chi tiết theo từng buổi khi có >= 2 buổi. Đếm 'Chờ trả lời' theo distinct guestId khi đủ dữ liệu (2 buổi / 2 khách / 1 khách trả lời cả 2 buổi -> báo đúng 1 khách chờ); với thiệp nhiều buổi 51+ lượt nhiều trang -> trả null & ghi rõ phạm vi, không bịa tổng. Luôn hiển thị .pagination-bar khi total > 0 kể cả trang lọc rỗng.",
            ],
          ],
        ),

        h1("3. Kết quả kiểm thử tự động & Chrome E2E Desktop"),
        bullet("Admin Unit Tests & Build: ", "tsc --noEmit 0 lỗi · 15/15 unit tests PASS (13 test cũ + 2 suite test mới cho R2 P0/1 & P1) · vite build PASS."),
        bullet("Test P0/1 mới: ", "Deferred publish ACK + gõ sửa đổi mới (bảo toàn draft, không tự phát hành), lỗi publish 500, và đổi ngữ cảnh A→B trong lúc đang phát hành."),
        bullet("Test P1 mới: ", "2 buổi / 2 khách / 1 khách trả lời cả 2 buổi (pendingGuests = 1); 55 lượt trên 2 buổi với trang 1 chỉ có 'declined' (tổng summaryByEvent = 28 lượt tham dự, pendingGuests = null có ghi rõ phạm vi, shouldShowRsvpPagination = true)."),
        bullet("Core API Regression: ", "tsc --noEmit 0 lỗi · 21/21 file, 76/76 tests PASS (0 thay đổi backend/D1/Cron)."),
        bullet("Chrome Headless E2E (1366×768 & 1440×900): ", "overflow = false, bodyFont = 15px, minBtnHeight = 44px, sidebar = 228px, 1 primary CTA trên Dashboard, 0 lỗi console/CSP/exception, localStorage = 0, sessionStorage = 0."),
        bullet("Ảnh Desktop (docs/screenshots/after/): ", "01-login-desktop.png, 03-dashboard-desktop.png (1366×768), 03-dashboard-1440x900.png (1440×900), 04-detail-couple-desktop.png, 05-detail-expiry-desktop.png, 06-detail-guests-desktop.png, 07-detail-responses-desktop.png, 08-admin-users-desktop.png."),

        p("Kết luận: Đã đóng đủ P0/1 và P1 bằng dữ liệu API hiện có mà không đổi thẩm mỹ Desktop đã duyệt. Sẵn sàng để Dot nghiệm thu chốt bản Admin V1 trước khi chuyển sang T0 thiết kế thiệp khách mời.", {
          bold: true,
          color: PASS_HEX,
        }),
      ],
    },
  ],
});

const outPath = path.resolve(process.cwd(), "docs/HANDOFF_DOT_ADMIN_V1_UX.docx");
const buf = await Packer.toBuffer(doc);
fs.writeFileSync(outPath, buf);
console.log(`Generated ${outPath} (${buf.length} bytes)`);
