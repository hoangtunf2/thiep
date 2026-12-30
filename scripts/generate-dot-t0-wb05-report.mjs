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

const CODE_SHA = "d7ddcf0";
const TEMPLATES_VER = "dd46ed7e-debe-48e5-a675-bf968eee5316";
const ADMIN_VER = "03cd4eba-5b59-4850-86e9-8ead240bbe24";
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
              text: "BÁO CÁO BÀN GIAO T0 (VÒNG 3) — ĐÓNG 2×P1 CUỐI WB-05 V14",
              bold: true,
              size: 28,
              color: PRIMARY_HEX,
              font: "Segoe UI",
            }),
          ],
        }),
        p("Giữ nguyên 3 bản sửa Vòng 1, bố cục & JS riêng V14 và Core API — Đóng dứt điểm 2 lỗi P1 còn lại từ Vòng 2", {
          italic: true,
          color: "475569",
        }),

        h1("1. Thông tin bản bàn giao"),
        makeTable(
          ["Hạng mục", "Giá trị xác nhận"],
          [
            ["Repository duy nhất", "https://github.com/hoangtunf2/thiep.git (không push backup, không merge main)"],
            ["Nhánh Git", "feat/templates-t0-wb05"],
            ["Code Commit SHA", CODE_SHA],
            ["Live Templates Preview", `https://wedding-templates-preview.wedding-core.workers.dev (Version ${TEMPLATES_VER}, chỉ env.ASSETS)`],
            ["Live Admin Preview", `https://wedding-admin-preview.wedding-core.workers.dev (Version ${ADMIN_VER}, bundle index-CIf4nOtl.js)`],
            ["Core Preview API", "https://wedding-core-preview.wedding-core.workers.dev (giữ nguyên 100%, 0 thay đổi)"],
          ],
        ),

        h1("2. Chi tiết khắc phục 2 lỗi P1 từ Vòng 2"),
        makeTable(
          ["Lỗi", "Biện pháp khắc phục (d7ddcf0)"],
          [
            [
              "P1 — Admin vẫn tạo/gắn/phát hành thiệp không có renderer",
              "Đặt mặc định emptyCreateForm là WB-05 (noir-editorial / 14.0). Thêm cờ hasGuestRenderer phân biệt rõ mẫu sẵn sàng và chưa hỗ trợ; validateTemplateLinkAction('ivory'/'minimal'/'floral') trả không hợp lệ. Khóa tạo/gắn/phát hành mẫu chưa có renderer; thiệp cũ ivory/1 giữ nguyên snapshot kèm cảnh báo và vô hiệu nút Phát hành.",
            ],
            [
              "P1 — Nút cuộn #names & SVG <use> bị <base href> điều hướng sang preview",
              "Xóa hoàn toàn thẻ <base href> khỏi guest-bootstrap.js và guest.html; đổi ./assets/ sang đường dẫn tuyệt đối /templates/noir-editorial/14.0/assets/ khi mount CSS/img để bảo toàn cả anchor #names lẫn inline SVG <use href='#photo-icon'>. Thêm xử lý click a.scroll-arrow dùng scrollIntoView giữ nguyên chính xác URL /i/<token>.",
            ],
          ],
        ),

        h1("3. Kết quả kiểm thử hồi quy & Chrome E2E thực tế"),
        bullet("Admin Unit Tests & Build: ", "tsc --noEmit 0 lỗi · 20/20 unit tests PASS (bổ sung test mặc định WB-05 V14, chặn ivory/minimal/floral, hasGuestRendererForTemplate, và guest-bootstrap.js không tạo <base>) · vite build PASS."),
        bullet("Core API Regression: ", "tsc --noEmit 0 lỗi · 21/21 file, 76/76 tests PASS."),
        bullet("Chrome Headless E2E (360/390/430px & 1366×768) trên live Cloudflare Preview: ", "PASS 100% — xác nhận nút + Tạo thiệp mặc định noir-editorial@14.0, thiệp cũ ivory/1 khóa Phát hành + hiện cảnh báo, bấm mũi tên cuộn ↓ giữ nguyên URL /i/<token> và cuộn tới #names (top=0px), 0 thẻ <base>, 0 ảnh demo ở bản khách 0 ảnh, 2 khách/2 sự kiện đúng quyền, gia hạn +7 ngày, thu hồi 0 PII, 0 lỗi console/CSP/storage."),

        p("Lưu ý: Chưa merge main, chưa gửi thật hay mở gửi hàng loạt. Safari iPhone thật cần Hoàng xác nhận trực tiếp trên máy iPhone.", {
          italic: true,
          color: "475569",
        }),
        p("Kết luận: Đã đóng toàn bộ lỗi T0 Vòng 1 & Vòng 2. Sẵn sàng để Dot nghiệm thu chốt T0 WB-05.", {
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
