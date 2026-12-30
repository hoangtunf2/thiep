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

const CODE_SHA = "917c290";
const TEMPLATES_VER = "6b769da7-3920-47b3-9289-4cbaf33922bf";
const ADMIN_VER = "f4c755d7-a085-4eeb-b0b4-bf130789a374";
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
              text: "BÁO CÁO BÀN GIAO T0 (VÒNG 2) — ĐÓNG P0 & 2×P1 WB-05 V14",
              bold: true,
              size: 28,
              color: PRIMARY_HEX,
              font: "Segoe UI",
            }),
          ],
        }),
        p("Giữ nguyên 100% thiết kế & hiệu ứng V14, giao diện Admin và Core API — Đóng đủ 3 lỗi từ Nghiệm thu T0 Vòng 1", {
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
            ["Live Admin Preview", `https://wedding-admin-preview.wedding-core.workers.dev (Version ${ADMIN_VER}, bundle index-D7BtINU9.js)`],
            ["Core Preview API", "https://wedding-core-preview.wedding-core.workers.dev (giữ nguyên 100%, 0 thay đổi)"],
          ],
        ),

        h1("2. Chi tiết khắc phục 3 lỗi từ Vòng 1"),
        makeTable(
          ["Lỗi", "Biện pháp khắc phục (917c290)"],
          [
            [
              "P0 — Chọn sai mẫu hoặc phiên bản",
              "templates/worker.ts phục vụ trang bootstrap nhẹ /guest-bootstrap.html cho /i/<token>. guest-bootstrap.js gọi /resolve và tra cứu chính xác (template.id, template.version) trong renderer-registry.js; chỉ nạp UI/JS V14 khi khớp đúng noir-editorial@14.0. Chặn thẳng ivory/1 và noir-editorial/15.0 (không mặc định V14).",
            ],
            [
              "P1 — Ảnh khách bị thay bằng ảnh demo",
              "Xóa sạch toàn bộ src/srcset ảnh demo cặp đôi/địa điểm/trang phục/album khỏi guest.html (ảnh demo chỉ còn ở trang xem mẫu tĩnh index.html). planWb05WeddingImages chỉ dùng ảnh wedding-wide được phép: 0 ảnh dùng placeholder trung tính + ẩn vòm/album; 1 ảnh gắn vào hero + ẩn vòm/album; không đoán ảnh địa điểm hay trang phục.",
            ],
            [
              "P1 — Kết quả nhận diện mẫu cũ còn hiệu lực",
              "Khi ô #tpl-link-input đổi (input event): lập tức xóa state.resolvedTemplate = null và vô hiệu hóa cả 2 nút Tạo/Gắn. Tại lúc click Tạo hoặc Gắn, gọi validateTemplateLinkAction(liveInput) xác thực lại trực tiếp ô input hiện tại (0 API call nếu không hợp lệ).",
            ],
          ],
        ),

        h1("3. Kết quả kiểm thử hồi quy & Chrome E2E thực tế"),
        bullet("Admin Unit Tests & Build: ", "tsc --noEmit 0 lỗi · 19/19 unit tests PASS (bổ sung 3 suite test mới cho P0 renderer registry ivory/1 & noir-editorial/15.0 & pin V14 sau khi thêm V15; P1 guest.html + 0/1/3 ảnh; P1 sửa URL rồi click ngay + đổi alias hợp lệ gắn đúng thiệp) · vite build PASS."),
        bullet("Core API Regression: ", "tsc --noEmit 0 lỗi · 21/21 file, 76/76 tests PASS."),
        bullet("Chrome Headless E2E (360/390/430px & 1366×768) trên live Cloudflare Preview: ", "PASS 100% — xác nhận khóa nút Tạo/Gắn ngay khi sửa ô URL, 0 ảnh demo trên bản khách 0 ảnh, chặn ivory/1 không mount V14, 2 khách/2 sự kiện đúng quyền, gia hạn +7 ngày giữ V14, thu hồi 0 PII, 0 console/CSP error, 0 storage."),
        bullet("Ảnh chụp kiểm chứng (docs/screenshots/t0/): ", "01-admin-template-link-desktop.png, 02-wb05-cover-390.png, 03-wb05-guest1-390.png, 04-wb05-guest2-two-events-390.png, 05-wb05-revoked-safe-390.png."),

        p("Lưu ý: Kiểm thử logic tự động không thay thế bước chủ studio duyệt thực tế trên Safari iPhone thật. Chưa merge main, chưa gửi thật, chưa dùng dữ liệu khách thật.", {
          italic: true,
          color: "475569",
        }),
        p("Kết luận: Đã đóng đủ cả 3 lỗi (P0 và 2×P1) của Vòng 1. Sẵn sàng để Dot nghiệm thu lại T0 Vòng 2.", {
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
