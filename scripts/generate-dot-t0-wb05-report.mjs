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

const CODE_SHA = "33f0d73";
const TEMPLATES_VER = "e79b7e93-3d1b-4e30-804a-8be55945e4a2";
const ADMIN_VER = "b963da24-5564-42cb-8a80-8ff8ddb7add6";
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
              text: "BÁO CÁO BÀN GIAO T0 — TÍCH HỢP WB-05 NOIR EDITORIAL (V14)",
              bold: true,
              size: 28,
              color: PRIMARY_HEX,
              font: "Segoe UI",
            }),
          ],
        }),
        p("Tích hợp nguyên bản WB-05 V14 nối Core Public API v1 + Mục Liên kết mẫu thiệp trong Wedding Admin (dữ liệu giả lập trên Cloudflare mới)", {
          italic: true,
          color: "475569",
        }),

        h1("1. Thông tin bản bàn giao"),
        makeTable(
          ["Hạng mục", "Giá trị xác nhận"],
          [
            ["Repository duy nhất", "https://github.com/hoangtunf2/thiep.git (không push backup, không merge main)"],
            ["Nhánh Git", "feat/templates-t0-wb05 (tách từ nền Admin R3 đã duyệt)"],
            ["Code Commit SHA", CODE_SHA],
            ["Source Pin WB-05 V14", "bc033b7f2a994cdc905132057827e8f700ccefe8 (SOURCE-MANIFEST.json giữ nguyên)"],
            ["Live Templates Preview", `https://wedding-templates-preview.wedding-core.workers.dev (Version ${TEMPLATES_VER}, chỉ env.ASSETS)`],
            ["URL mẫu WB-05 đã đăng ký", "https://wedding-templates-preview.wedding-core.workers.dev/templates/noir-editorial/14.0/"],
            ["Live Admin Preview", `https://wedding-admin-preview.wedding-core.workers.dev (Version ${ADMIN_VER}, bundle index-CaFAcIUF.js)`],
            ["Core Preview API", "https://wedding-core-preview.wedding-core.workers.dev (chỉ cập nhật PUBLIC_INVITE_ORIGIN & CORS preview)"],
          ],
        ),

        h1("2. Chi tiết tích hợp T0 WB-05"),
        makeTable(
          ["Hạng mục", "Kết quả triển khai (33f0d73)"],
          [
            [
              "Template Registry & Allowlist",
              "Đăng ký ID noir-editorial, version 14.0 (mã WB-05) trong admin/src/template-registry.ts. Chỉ chấp nhận alias/URL preview chính thức; từ chối mọi URL website tùy ý (0 fetch). Xóa alias hoặc thêm V15 không ảnh hưởng link V14 đã phát hành.",
            ],
            [
              "Nguyên bản WB-05 V14 + Live Resolver",
              "Giữ nguyên font nhúng OFL, CSS inline, hiệu ứng mở cánh, chồng tên nửa chữ, lớp hoa một bên (alpha mask), carousel ngang cùng motion-v13.js và album-carousel-v7.js. Nối POST /api/v1/public/invitation/resolve và POST /open (chỉ gọi khi khách bấm MỞ THIỆP) bằng textContent thuần. Bỏ RSVP/wishes, bỏ thanh demo.",
            ],
            [
              "Quy tắc ảnh địa điểm & Google Maps",
              "Không đoán ảnh địa điểm từ thứ tự/alt của wedding.images[] (ẩn gọn khối ảnh địa điểm trên link khách V1). Nút Chỉ đường dùng URL Google Maps chuẩn (dir/?api=1&destination=...), không nhúng bản đồ, không API key.",
            ],
            [
              "Mục Liên kết mẫu thiệp trong Admin",
              "Thêm màn Liên kết mẫu thiệp trong sidebar Admin: dán URL WB-05 → nhận diện mẫu → tạo thiệp mới hoặc gắn vào thiệp đang sửa. Tab Giao diện hỗ trợ chọn WB-05 và lưu cố định templateVersion = 14.0.",
            ],
          ],
        ),

        h1("3. Kết quả kiểm thử tự động & Chrome E2E thực tế"),
        bullet("Admin Unit Tests & Build: ", "tsc --noEmit 0 lỗi · 16/16 unit tests PASS (gồm allowlist, chặn URL tùy ý, xóa alias & đăng ký V15 không đổi V14) · vite build PASS."),
        bullet("Core API Regression: ", "tsc --noEmit 0 lỗi · 21/21 file, 76/76 tests PASS (0 thay đổi logic Core, D1 hay Cron)."),
        bullet("Chrome E2E Mobile 360/390/430px & Desktop 1366×768: ", "0 tràn ngang, 0 lỗi console/CSP/exception, localStorage = 0, sessionStorage = 0."),
        bullet("2 khách / 2 sự kiện: ", "Khách 1 (chỉ mời Lễ Vu Quy) không thấy Tiệc Cưới Tối; Khách 2 (mời cả 2 buổi) thấy đủ 2 buổi & 2 nút Chỉ đường Google Maps."),
        bullet("Gia hạn & Thu hồi: ", "Gia hạn +7 ngày giữ nguyên link và phiên bản 14.0; thu hồi link hiển thị màn hình 'Thiệp mời không còn khả dụng' an toàn, 0 PII, 0 tên mẫu mặc định."),
        bullet("Ảnh chụp kiểm chứng (docs/screenshots/t0/): ", "01-admin-template-link-desktop.png, 02-wb05-cover-390.png, 03-wb05-guest1-390.png, 04-wb05-guest2-two-events-390.png, 05-wb05-revoked-safe-390.png."),

        p("Lưu ý: Bộ ảnh trong assets/wb05-reference/ là ảnh mẫu minh họa, không dùng thương mại; cần chủ studio duyệt thêm trên Safari iPhone thật trước khi chốt dùng dữ liệu thật.", {
          italic: true,
          color: "475569",
        }),
        p("Kết luận: Hoàn tất T0 WB-05 trên nhánh feat/templates-t0-wb05 và Cloudflare preview mới. Sẵn sàng để Dot nghiệm thu và Hoàng dùng thử quy trình dán link WB-05.", {
          bold: true,
          color: PASS_HEX,
        }),
      ],
    },
  ],
});

const outPath = path.resolve(process.cwd(), "docs/HANDOFF_DOT_T0_WB05.docx");
const buf = await Packer.toBuffer(doc);
fs.writeFileSync(outPath, buf);
console.log(`Generated ${outPath} (${buf.length} bytes)`);
