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

const CODE_SHA = "447fe31";
const CORE_VER = "8ab18b70-8f1a-4781-ab83-6b911b6cf0e6";
const TEMPLATES_VER = "089a4f56-eca7-4e13-b465-58a97bd71885";
const ADMIN_VER = "fffb87e0-eb35-4488-8b4e-e987bb201c0f";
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
              text: "BÁO CÁO BÀN GIAO E1 — TRÌNH CHỈNH SỬA THIỆP TRỰC QUAN",
              bold: true,
              size: 28,
              color: PRIMARY_HEX,
              font: "Segoe UI",
            }),
          ],
        }),
        p("Bố cục 3 cột Desktop Admin + Schema visualOverrides xác thực phía server + Nối trực tiếp WB-05 V14 (chưa mở E2, chưa merge main)", {
          italic: true,
          color: "475569",
        }),

        h1("1. Thông tin bản bàn giao"),
        makeTable(
          ["Hạng mục", "Giá trị xác nhận"],
          [
            ["Repository duy nhất", "https://github.com/hoangtunf2/thiep.git (không push backup, không merge main)"],
            ["Nhánh Git", "feat/admin-visual-editor-e1 (tách từ T0 Vòng 3 d7ddcf0)"],
            ["Code Commit SHA", CODE_SHA],
            ["Live Admin Preview", `https://wedding-admin-preview.wedding-core.workers.dev (Version ${ADMIN_VER}, bundle index-DMr5rqCz.js)`],
            ["Live Templates Preview", `https://wedding-templates-preview.wedding-core.workers.dev (Version ${TEMPLATES_VER})`],
            ["Live Core Preview", `https://wedding-core-preview.wedding-core.workers.dev (Version ${CORE_VER}, 0 D1 migration)`],
          ],
        ),

        h1("2. Chi tiết triển khai E1"),
        makeTable(
          ["Hạng mục", "Kết quả thực hiện (447fe31)"],
          [
            [
              "Schema & Server Validation",
              "Lưu override riêng theo wedding + (templateId, templateVersion) trong theme.visualOverrides (schemaVersion: 1), tự đóng gói vào snapshot bất biến khi phát hành. Server (Zod) khóa danh sách slot hợp lệ (textSlots, imageSlots hero/arch/gallery-1..4), font đủ dấu tiếng Việt, giới hạn cỡ chữ 75–135%, dịch -24..+24px, zoom 1–2x, chỉ nhận ảnh HTTPS, sanitize XSS.",
            ],
            [
              "Trình chỉnh sửa 3 cột Desktop",
              "Tab 'Chỉnh sửa thiệp' gồm: Trái (danh sách khối/vùng, Undo/Redo, Khôi phục mặc định); Giữa (preview điện thoại authenticated 360/390/430px không dùng iframe khách & giữ strict CSP style-src 'self', bấm trực tiếp chữ/ảnh để chọn); Phải (inspector thuộc tính chữ & ảnh, chọn/thêm ảnh vào kho riêng của thiệp, crop/zoom không méo).",
            ],
            [
              "Đồng bộ dữ liệu & WB-05 V14",
              "Tên cô dâu/chú rể và câu chuyện dùng 1 nguồn duy nhất từ Core (sửa 1 chỗ đồng bộ toàn thiệp). WB-05 V14 (wb05-live-resolver.js) áp dụng textSlots + imageSlots kèm focal point/zoom, không đoán ảnh địa điểm/trang phục, 0 ảnh demo trên bản khách.",
            ],
          ],
        ),

        h1("3. Kết quả kiểm thử & Hạn chế ghi nhận"),
        bullet("Core API Regression + E1 Integration: ", "tsc --noEmit 0 lỗi · 22/22 file, 77/77 tests PASS (gồm cô lập Wedding A/B, snapshot bất biến khi sửa nháp, từ chối override sai schema HTTP 400, sanitize XSS)."),
        bullet("Admin Unit Tests & Build: ", "tsc --noEmit 0 lỗi · 21/21 unit tests PASS (gồm EditorUndoStack, schema WB-05, explicit imageSlots + crop/zoom + xóa hero không rơi về ảnh demo) · vite build PASS."),
        bullet("Chrome Headless E2E (1440×900 & Mobile 360/390/430px) trên live Preview: ", "PASS 100% — bố cục 3 cột, chuyển khổ 360/390/430px, bấm trực tiếp hero.groom, đổi màu #9F1239, đổi font serif, Undo/Redo, Lưu nháp, Phát hành, cô lập Wedding B, tên tiếng Việt dài không tràn ngang, 0 lỗi console/CSP/storage."),
        bullet("Ảnh chụp kiểm chứng (docs/screenshots/e1/): ", "01-editor-desktop-1440.png, 02-wb05-with-overrides-390.png."),
        bullet("Hạn chế phạm vi E1: ", "Thêm ảnh vào kho thiệp hiện dùng URL HTTPS qua API /media hiện có (chưa mở upload binary R2); ảnh địa điểm riêng theo sự kiện để trống đúng quy tắc; Safari iPhone thật cần Hoàng kiểm tra trực tiếp."),

        p("Kết luận: Hoàn tất E1 trên nhánh feat/admin-visual-editor-e1 và Cloudflare preview mới. Sẵn sàng để Dot nghiệm thu E1 trước khi mở E2.", {
          bold: true,
          color: PASS_HEX,
        }),
      ],
    },
  ],
});

const outPath = path.resolve(process.cwd(), "docs/HANDOFF_DOT_E1.docx");
const buf = await Packer.toBuffer(doc);
fs.writeFileSync(outPath, buf);
console.log(`Generated ${outPath} (${buf.length} bytes)`);
