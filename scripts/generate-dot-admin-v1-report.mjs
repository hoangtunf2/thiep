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

const CODE_SHA = "bd23e22e95434b21e1b766c05404b16823973039";
const BORDER_COLOR = "CBD5E1";
const PRIMARY_HEX = "1E3A5F";
const ACCENT_BG = "EFF6FF";
const PASS_HEX = "15803D";

function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 210, after: 85 },
    children: [new TextRun({ text, bold: true, size: 25, color: PRIMARY_HEX, font: "Segoe UI" })],
  });
}

function p(text, opts) {
  return new Paragraph({
    spacing: { after: 75 },
    children: [
      new TextRun({
        text,
        bold: opts?.bold,
        italics: opts?.italic,
        color: opts?.color ?? "1E293B",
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
    width: opts?.widthPct ? { size: opts.widthPct, type: WidthType.PERCENTAGE } : undefined,
    shading: opts?.shade ? { type: ShadingType.CLEAR, fill: opts.shade } : undefined,
    margins: { top: 65, bottom: 65, left: 80, right: 80 },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
      bottom: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
      left: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
      right: { style: BorderStyle.SINGLE, size: 4, color: BORDER_COLOR },
    },
    children: [
      new Paragraph({
        children: [
          new TextRun({
            text,
            bold: opts?.bold,
            color: opts?.color ?? "1E293B",
            size: 16,
            font: "Segoe UI",
          }),
        ],
      }),
    ],
  });
}

const fixTable = new Table({
  width: { size: 100, type: WidthType.PERCENTAGE },
  rows: [
    new TableRow({
      tableHeader: true,
      children: [
        cell("Lỗi Dot R2", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 20 }),
        cell("Khắc phục (chỉ frontend admin/)", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 46 }),
        cell("Xác minh", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 24 }),
        cell("KQ", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 10 }),
      ],
    }),
    new TableRow({
      children: [
        cell("P0-1: await file.text() & hash mẫu ghi state không kiểm context", { bold: true }),
        cell("Thêm readCsvFileGuarded(): đọc file.text() và hash vào biến cục bộ, kiểm lại (sessionGen, weddingId, tab) sau mọi await trước khi ghi state."),
        cell("Unit test deferred file.text() + đổi A->B & logout/login -> trả null, không lộ CSV sang B."),
        cell("PASS", { bold: true, color: PASS_HEX }),
      ],
    }),
    new TableRow({
      children: [
        cell("P0-2: hash trước commitCsv & multi-chunk previewDeliveries dùng token mới", { bold: true }),
        cell("apiRequest chặn trước fetch theo expectedSessionGen; executeCsvCommitGuarded kiểm trước & sau hash; listAllActiveInviteIds/previewDeliveries kiểm trước mỗi lô 50 và dừng ngay khi đổi ngữ cảnh."),
        cell("Unit test deferred hash + relogin (0 fetch) & 120-invite multi-chunk dừng sau đúng lô 1."),
        cell("PASS", { bold: true, color: PASS_HEX }),
      ],
    }),
    new TableRow({
      children: [
        cell("P1: buildGoogleMapsUrl nhận mọi http(s) & fallback search", { bold: true }),
        cell("Thêm isValidGoogleMapsUrl() chỉ chấp nhận hostname Google Maps chính chủ; fallback chuẩn https://www.google.com/maps/dir/?api=1&destination=... (không API key/nhúng)."),
        cell("Unit test reject evil.example + Chrome E2E Desktop & Mobile (0 tràn ngang)."),
        cell("PASS", { bold: true, color: PASS_HEX }),
      ],
    }),
  ],
});

const doc = new Document({
  sections: [
    {
      properties: {},
      children: [
        new Paragraph({
          alignment: AlignmentType.LEFT,
          spacing: { after: 50 },
          children: [
            new TextRun({
              text: "BÁO CÁO NGHIỆM THU WEDDING ADMIN V1 — VÒNG 3 (FIX REVIEW R2)",
              bold: true,
              size: 27,
              color: PRIMARY_HEX,
              font: "Segoe UI",
            }),
          ],
        }),
        p("Gửi: Dot (Reviewer kỹ thuật) & Hoàng (Chủ sản phẩm) | Ngày: 29/12/2026", {
          italic: true,
          color: "475569",
        }),
        p(
          "Khắc phục trọn vẹn 2 lỗi P0 (đổi ngữ cảnh giữa await file.text() / sha256ShortHex / nhiều lô previewDeliveries) và 1 lỗi P1 (Google Maps directions URL + xác thực hostname Google Maps) chỉ trên frontend admin/. Core C5 giữ nguyên hoàn toàn; chưa merge main, chưa bật gửi thật, chưa mua dịch vụ hay tiếp xúc dữ liệu khách thật.",
        ),

        h1("1. Thông Tin Bàn Giao"),
        bullet("Repository chính duy nhất: ", "https://github.com/hoangtunf2/thiep.git | Nhánh: feat/admin-v1"),
        bullet("Commit mã nguồn, test & ảnh vòng 3: ", CODE_SHA),
        bullet("Link Web Admin Preview: ", "https://wedding-admin-preview.wedding-core.workers.dev (Version 0d87156f, chỉ có env.ASSETS, 0 D1, 0 secret, run_worker_first=true)"),
        bullet("Tài khoản thử nghiệm: ", "hoang-preview@example.invalid & studio-tenant-b@example.invalid lưu cục bộ trong .env.preview.local (đã gitignore, không commit/in mật khẩu)."),

        h1("2. Bảng Đối Chiếu Khắc Phục Review Vòng 2"),
        fixTable,

        h1("3. Kết Quả Kiểm Thử Tuần Tự"),
        bullet("Admin V1: ", "npm run typecheck PASS | npm test PASS (9/9 — đủ 6 test R1 + 3 test R2 mới) | npm run build PASS (index-CMyJ6bEm.js, 20.31 kB gzip)."),
        bullet("Chrome E2E thực tế (Desktop 1440x900 & Mobile 390x844): ", "Tạo thiệp qua modal UI (ui-r3-02716d), xác minh link Google Maps dir/?api=1&destination=... cả Desktop & Mobile (0 tràn ngang), đổi A->B xóa sạch CSV, màn Quản lý tài khoản, đăng nhập/xuất tài khoản Hoàng, 0 lỗi console/CSP, localStorage=0, sessionStorage=0."),
        bullet("Hồi quy Core C5: ", "npm run typecheck PASS | npm test PASS (21/21 suites, 76/76 tests)."),
      ],
    },
  ],
});

const outPath = path.resolve(import.meta.dirname, "../docs/HANDOFF_DOT_ADMIN_V1.docx");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
const buffer = await Packer.toBuffer(doc);
fs.writeFileSync(outPath, buffer);
console.log(`Generated Round 3 Admin V1 Word report: ${outPath} (${buffer.byteLength} bytes)`);
