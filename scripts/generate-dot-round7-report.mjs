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

const FIX_SHA = "e953f5392a3cde98258d42ba313d2c40cb801204";
const BUNDLE_INFO = "Total Upload: 1017.26 KiB / gzip: 169.33 KiB";
const BORDER_COLOR = "CBD5E1";
const PRIMARY_HEX = "1E3A5F";
const ACCENT_BG = "EFF6FF";
const PASS_HEX = "15803D";

function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 240, after: 100 },
    children: [new TextRun({ text, bold: true, size: 28, color: PRIMARY_HEX, font: "Segoe UI" })],
  });
}

function p(text, opts) {
  return new Paragraph({
    spacing: { after: 90 },
    children: [
      new TextRun({
        text,
        bold: opts?.bold,
        italics: opts?.italic,
        color: opts?.color ?? "1E293B",
        size: 20,
        font: "Segoe UI",
      }),
    ],
  });
}

function bullet(lead, detail) {
  return new Paragraph({
    bullet: { level: 0 },
    spacing: { after: 65 },
    children: [
      new TextRun({ text: lead, bold: true, size: 20, color: "0F172A", font: "Segoe UI" }),
      new TextRun({ text: detail, size: 20, color: "334155", font: "Segoe UI" }),
    ],
  });
}

function cell(text, opts) {
  return new TableCell({
    width: opts?.widthPct ? { size: opts.widthPct, type: WidthType.PERCENTAGE } : undefined,
    shading: opts?.shade ? { type: ShadingType.CLEAR, fill: opts.shade } : undefined,
    margins: { top: 85, bottom: 85, left: 100, right: 100 },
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
            size: 18,
            font: "Segoe UI",
          }),
        ],
      }),
    ],
  });
}

const summaryTable = new Table({
  width: { size: 100, type: WidthType.PERCENTAGE },
  rows: [
    new TableRow({
      tableHeader: true,
      children: [
        cell("Hạng mục", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 22 }),
        cell("File thay đổi", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 24 }),
        cell("Chi tiết khắc phục & Xác minh", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 44 }),
        cell("Kết quả", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 10 }),
      ],
    }),
    new TableRow({
      children: [
        cell("In-flight thu quyền sự kiện A (khi còn B)", { bold: true }),
        cell("src/domain/invitations/service.ts (buildPublicInvitationDto)"),
        cell("Thay truy vấn cuối SELECT 1 ... LIMIT 1 bằng SELECT DISTINCT ge.event_id với đủ ràng buộc live UTC/published/active. Lọc cả wedding.events và guest.rsvps theo tập event_id thực còn quyền; nếu còn 0 sự kiện trả null -> HTTP 404 (0 byte PII)."),
        cell("PASS", { bold: true, color: PASS_HEX }),
      ],
    }),
    new TableRow({
      children: [
        cell("Test tái hiện thu hồi sự kiện in-flight", { bold: true }),
        cell("tests/e2e/dot-review-round6-regressions.test.ts"),
        cell("2 test mới: (1) Xóa guest_events(A) ngay trước bước đọc RSVP cuối khi khách được mời A & B -> phản hồi chỉ còn B & RSVP B, 0 dữ liệu A; (2) Xóa cả A & B -> trả 404 với 0 PII."),
        cell("PASS (2/2)", { bold: true, color: PASS_HEX }),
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
          spacing: { after: 60 },
          children: [
            new TextRun({
              text: "BÁO CÁO KHẮC PHỤC IN-FLIGHT EVENT SCOPE (FIX d5e0647)",
              bold: true,
              size: 30,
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
          "Tiếp nối từ nhánh fix/dot-review-c8946b4 (commit d5e0647, nơi Dot đã xác nhận 74/74 test đạt), bản sửa này xử lý dứt điểm lỗi thu hồi quyền xem một phần sự kiện (A trong A/B) khi request resolve đang chạy trên repository chính thức hoangtunf2/thiep.",
        ),

        h1("1. Thông Tin Commit & Kiểm Thử Tuần Tự"),
        bullet("Repository chính duy nhất: ", "https://github.com/hoangtunf2/thiep.git (tuyệt đối không push repo cũ)"),
        bullet("Nhánh sửa riêng: ", "fix/dot-review-d5e0647 (tách từ d5e0647, chưa merge main, chưa deploy Cloudflare)"),
        bullet("Commit mã nguồn & test: ", FIX_SHA),
        bullet("npm run typecheck: ", "PASS (0 lỗi TypeScript)"),
        bullet("npm test: ", "PASS — 21/21 suites, 76/76 tests (giữ nguyên toàn bộ 74/74 test cũ + 2/2 test mới)"),
        bullet("npm run deploy:dry-run: ", `PASS (${BUNDLE_INFO})`),

        h1("2. Bảng Tóm Tắt Thay Đổi"),
        summaryTable,

        p(
          "Lệnh kiểm thử cho Dot: git fetch origin && git checkout fix/dot-review-d5e0647 && npm run typecheck && npm test && npm test -- tests/e2e/dot-review-round6-regressions.test.ts && npm run deploy:dry-run",
          { bold: true, color: PRIMARY_HEX },
        ),
      ],
    },
  ],
});

const outPath = path.resolve(import.meta.dirname, "../docs/HANDOFF_DOT_FIX_d5e0647.docx");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
const buffer = await Packer.toBuffer(doc);
fs.writeFileSync(outPath, buffer);
console.log(`Generated Word report: ${outPath} (${buffer.byteLength} bytes)`);
