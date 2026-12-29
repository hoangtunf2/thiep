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

const CODE_SHA = "12f9d2c";
const WORKER_VERSION = "3f5eecac-87a0-4ee5-beb5-9bb9702206ab";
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
              text: "BÁO CÁO BÀN GIAO (VÒNG 2) — WEDDING ADMIN V1 UX POLISH & FIX P0",
              bold: true,
              size: 28,
              color: PRIMARY_HEX,
              font: "Segoe UI",
            }),
          ],
        }),
        p("Khắc phục dứt điểm lỗi chặn P0 Lưu nháp → Phát hành & tinh chỉnh giao diện Desktop Studio cao cấp (1366×768 và 1440×900)", {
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
            ["Bundle Live JS / CSS", "index-CGlL61SK.js (105.22 kB) · index-FaqXbfwX.css (19.74 kB), chỉ gắn env.ASSETS"],
            ["Core API Preview", "https://wedding-core-preview.wedding-core.workers.dev (giữ nguyên 100%, 0 thay đổi)"],
          ],
        ),

        h1("2. Khắc phục lỗi chặn P0 — Luồng Lưu nháp → Phát hành"),
        bullet("Bắt ngữ cảnh trước mọi await: ", "btn-publish-wedding chốt startSessionGen, targetWid và draftMutationVersion trước khi gọi saveCurrentWeddingDraft; kiểm tra lại toàn bộ ngữ cảnh trước và sau khi phát hành."),
        bullet("Bảo vệ tầng API (expectedSessionGen): ", "Bổ sung expectedSessionGen vào adminApi.patchWedding và adminApi.publishWedding; nếu phiên thay đổi, yêu cầu tự hủy trước khi gọi fetch (0 API call dưới phiên mới)."),
        bullet("Kết quả lưu theo phiên bản nháp & giữ sửa đổi mới: ", "saveCurrentWeddingDraft trả về SaveDraftOutcome (ok, savedDraftVersion, hasNewerEdits); nếu người dùng gõ thêm trong lúc đang lưu, không xóa cờ hasUnsavedChanges và không phát hành nhầm bản cũ."),
        bullet("Khóa nút & chống nhấn lặp: ", "Thêm state.publishingWedding khóa nút Lưu nháp / Xem trước dữ liệu / Phát hành khi đang xử lý."),
        bullet("Unit tests bổ sung (13/13 PASS): ", "Mô phỏng đủ 5 tình huống: đổi phiên trong lúc lưu A (0 fetch), đổi thiệp A→B, lỗi lưu nháp, gõ sửa đổi mới trong lúc lưu, và phát hành hợp lệ đúng startSessionGen."),

        h1("3. Tinh chỉnh giao diện Studio cao cấp trên Desktop (1366×768 & 1440×900)"),
        makeTable(
          ["Hạng mục Dot yêu cầu", "Kết quả thực hiện (12f9d2c)"],
          [
            ["Desktop-first (1366×768 & 1440×900)", "Ưu tiên danh sách thiệp, tìm kiếm, lọc và lối tắt Sắp hết hạn trên Dashboard; nén 4 KPI thành 1 dải gọn (.kpi-strip)."],
            ["Sidebar 220–232px & 1 CTA chính", "Sidebar thu gọn còn 228px; xóa nút đỏ lặp ở sidebar, mỗi màn chỉ giữ duy nhất 1 CTA chính màu đỏ rượu (#9F1239)."],
            ["Header chi tiết không lặp", "Topbar dùng breadcrumb nhẹ (← Thiệp cưới / Tiêu đề thiệp); tên cặp đôi là tiêu đề duy nhất, trạng thái và hạn nằm ngay bên dưới."],
            ["Phân cấp thị giác tinh gọn", "Giảm khung viền/bóng, xóa dải gradient trên mọi KPI; dùng nền kem dịu #FAF8F5 + thẻ trắng, chữ navy #1E293B, bo góc 8–12px, icon 16–18px."],
            ["Nhập khách 3 bước gọn", "Stepper ngang nhỏ gọn (.stepper-compact), chỉ hiện duy nhất 1 CTA bước tiếp theo (Kiểm tra danh sách → Xác nhận tạo link mời); bảng xem trước đặt ngay bên dưới."],
            ["Xem trước & Phản hồi", "Đổi nút thành 'Xem trước dữ liệu'. Tab Phản hồi phân biệt rõ 'khách' và 'người dự tiệc', thêm cột 'Chờ trả lời' và hỗ trợ phân trang thật (Trang trước / Trang sau)."],
          ],
        ),

        h1("4. Kết quả kiểm thử & Bộ ảnh Desktop"),
        bullet("Admin Unit Tests & Build: ", "tsc --noEmit 0 lỗi · 13/13 unit tests PASS · vite build PASS."),
        bullet("Core API Regression: ", "tsc --noEmit 0 lỗi · 21/21 file, 76/76 tests PASS (0 thay đổi backend/D1/Cron)."),
        bullet("Chrome Headless E2E (1366×768 & 1440×900): ", "overflow = false, bodyFont = 15px, minBtnHeight = 44px, sidebar = 228px, 1 primary CTA trên Dashboard, 0 lỗi console/CSP/exception, localStorage = 0, sessionStorage = 0."),
        bullet("Ảnh Desktop (docs/screenshots/after/): ", "01-login-desktop.png, 03-dashboard-desktop.png (1366×768), 03-dashboard-1440x900.png (1440×900), 04-detail-couple-desktop.png, 05-detail-expiry-desktop.png, 06-detail-guests-desktop.png, 07-detail-responses-desktop.png, 08-admin-users-desktop.png."),

        p("Kết luận: Đã đóng lỗi chặn P0 và hoàn thiện tinh chỉnh giao diện Desktop cao cấp. Sẵn sàng để Dot nghiệm thu lại bản preview (chưa merge main, chưa gửi thật, chưa dùng dữ liệu khách thật).", {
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
