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
    spacing: { after: 60 },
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
    margins: { top: 80, bottom: 80, left: 100, right: 100 },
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

const checks = [
  ["1. GET /health", "HTTP 200, status=ok, apiVersion=1"],
  ["2. Contract JSON", "openapi.json=200, invitation.schema.json=200, demo-fixture.json=200"],
  ["3. /smoke & CORS Guard", "HTTP 200 (no-store, no-referrer, noindex, nosniff); evil Origin CORS bị chặn 403"],
  ["4. Admin Bootstrap & Auto-Lock", "Lần 1=201 (tạo admin giả), lần 2=403 (BOOTSTRAP_ALLOW_MULTIPLE=false tự khóa)"],
  ["5. Admin Login", "HTTP 200, cấp session Bearer token (không in log)"],
  ["6. Wedding Publish & 15-Day TTL", "Tạo thiệp mẫu + 2 sự kiện mẫu + publish rev#1 -> TTL chính xác 360 giờ (15 ngày)"],
  ["7. CSV Preview & Commit", "5/5 khách giả Unicode hợp lệ, cấp đủ 5 opaque token 192-bit"],
  ["8. Public Resolve & Privacy Headers", "POST=200, đủ header no-store/no-referrer/noindex, GET bị chặn"],
  ["9. Public /open, /rsvp, /wishes", "open=200, rsvp=200, wish=201 (đã lọc XSS <script>, mặc định private)"],
  ["10. Expiry Extension (+5 ngày)", "PATCH /expiry optimistic v1->v2 HTTP 200; link khách & RSVP giữ nguyên"],
  ["11. Share Preview & Disabled SMS", "deliveries/preview=200 (1 mục), sms_disabled bị chặn HTTP 403"],
  ["12. CSV Export & Bad Token 404", "export?type=rsvps=200 (UTF-8 BOM), token sai trả 404 với 0 byte PII"],
];

const smokeTable = new Table({
  width: { size: 100, type: WidthType.PERCENTAGE },
  rows: [
    new TableRow({
      tableHeader: true,
      children: [
        cell("Hạng mục kiểm thử C5 Remote", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 30 }),
        cell("Kết quả xác minh trực tiếp trên workers.dev", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 58 }),
        cell("Trạng thái", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 12 }),
      ],
    }),
    ...checks.map(
      ([name, detail]) =>
        new TableRow({
          children: [
            cell(name, { bold: true }),
            cell(detail),
            cell("PASS", { bold: true, color: PASS_HEX }),
          ],
        }),
    ),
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
              text: "BÁO CÁO NGHIỆM THU GATE C5 — CLOUDFLARE REMOTE PREVIEW",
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
          "Triển khai môi trường Cloudflare Remote Preview (gói miễn phí) trên tài khoản Cloudflare mới của Hoàng và hoàn tất trọn bộ 12/12 bài kiểm thử E2E bằng 100% dữ liệu giả lập. Tuyệt đối không đụng hệ thống/repo/profile cũ, chưa merge main, chưa dùng dữ liệu khách thật, chưa mở T0.",
        ),

        h1("1. Hạ Tầng Cloudflare Preview Đã Cấp Phát"),
        bullet("Repository chính duy nhất: ", "https://github.com/hoangtunf2/thiep.git (nhánh feat/c5-remote-preview tách từ ed0d51f)"),
        bullet("Cloudflare Account & Profile: ", "hoangtunf2@gmail.com | Account ID: b121ca62de439f52e94e7f9f9d785a3d (ghim trong wrangler.jsonc env.preview) | Profile: wedding-new"),
        bullet("Worker Preview URL: ", "https://wedding-core-preview.wedding-core.workers.dev (startup 69ms, Upload 1017.26 KiB / gzip 169.33 KiB)"),
        bullet("D1 Remote Database: ", "wedding-core-preview-db (UUID: ce24ad89-5afb-4156-9100-a372b8a21e8c, vùng APAC/HKG, 5/5 migration 0001–0005 ✅)"),
        bullet("Cron Trigger & Secrets: ", "Cron */15 * * * * đã kích hoạt; 3 secret (SESSION_SECRET, TOKEN_ENCRYPTION_KEY, BOOTSTRAP_ADMIN_KEY) lưu dạng secret_text 256-bit (0 rò rỉ ra log/chat/git)."),
        bullet("Kiểm thử local giữ nguyên: ", "npm run typecheck PASS, npm test PASS (21/21 suites, 76/76 tests), deploy:dry-run & deploy:preview:dry-run PASS."),

        h1("2. Kết Quả 12/12 Bài Kiểm Thử E2E Dữ Liệu Giả Trên Remote"),
        smokeTable,

        h1("3. Lưu Ý Bảo Mật & Điểm Dừng"),
        bullet(
          "URL workers.dev công khai: ",
          "URL preview trên workers.dev mở truy cập mạng công cộng (có thể gắn Cloudflare Access nếu muốn chặn lớp mạng). Mọi endpoint quản trị đều khóa bằng Bearer token, /bootstrap đã tự khóa 403, và link khách dùng opaque token 192-bit.",
        ),
        bullet(
          "Điểm dừng chờ nghiệm thu: ",
          "Chưa merge main, chưa đưa dữ liệu thật, chưa tạo repo wedding-templates (T0). Sẵn sàng để Dot nghiệm thu Gate C5 và Hoàng quyết định bước tiếp theo.",
        ),
      ],
    },
  ],
});

const outPath = path.resolve(import.meta.dirname, "../docs/HANDOFF_DOT_C5_REMOTE_PREVIEW.docx");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
const buffer = await Packer.toBuffer(doc);
fs.writeFileSync(outPath, buffer);
console.log(`Generated C5 Word report: ${outPath} (${buffer.byteLength} bytes)`);
