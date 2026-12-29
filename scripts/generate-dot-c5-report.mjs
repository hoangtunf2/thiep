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
    spacing: { before: 220, after: 95 },
    children: [new TextRun({ text, bold: true, size: 26, color: PRIMARY_HEX, font: "Segoe UI" })],
  });
}

function p(text, opts) {
  return new Paragraph({
    spacing: { after: 85 },
    children: [
      new TextRun({
        text,
        bold: opts?.bold,
        italics: opts?.italic,
        color: opts?.color ?? "1E293B",
        size: 19,
        font: "Segoe UI",
      }),
    ],
  });
}

function bullet(lead, detail) {
  return new Paragraph({
    bullet: { level: 0 },
    spacing: { after: 55 },
    children: [
      new TextRun({ text: lead, bold: true, size: 19, color: "0F172A", font: "Segoe UI" }),
      new TextRun({ text: detail, size: 19, color: "334155", font: "Segoe UI" }),
    ],
  });
}

function cell(text, opts) {
  return new TableCell({
    width: opts?.widthPct ? { size: opts.widthPct, type: WidthType.PERCENTAGE } : undefined,
    shading: opts?.shade ? { type: ShadingType.CLEAR, fill: opts.shade } : undefined,
    margins: { top: 70, bottom: 70, left: 85, right: 85 },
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
            size: 17,
            font: "Segoe UI",
          }),
        ],
      }),
    ],
  });
}

const beforeAfterRows = [
  ["status", "published", "archived", "published", "published"],
  ["slug", "c5-cron-a-1f37ac", "purged-wedaaf48f00-...", "c5-cron-b-6b2d3a", "c5-cron-b-6b2d3a"],
  ["title / couple", "Thiệp Giả A / Cô Dâu A", "[PURGED] / [PURGED]", "Thiệp Giả B / Cô Dâu B", "Giữ nguyên"],
  ["purged_at", "null", "2026-12-29T16:15:01.387Z", "null", "null"],
  ["full_purged_at", "null", "2026-12-29T16:15:01.387Z", "null", "null"],
  ["published_revision_id", "rev_700eb78b-...", "null", "rev_d6df1258-...", "rev_d6df1258-..."],
  ["guests / tokens", "2 / 2", "0 / 0", "2 / 2", "2 / 2"],
  ["rsvps / wishes", "1 / 1", "0 / 0", "1 / 2", "1 / 2"],
  ["events / revisions / media", "1 / 1 / 1", "0 / 0 / 0", "1 / 1 / 1", "1 / 1 / 1"],
  ["guest_events / import_items", "2 / 2", "0 / 0", "2 / 2", "2 / 2"],
  ["audit (wedding.created)", '{"status":"draft"}', '{"purged":true}', '{"status":"draft"}', '{"status":"draft"}'],
];

const cronTable = new Table({
  width: { size: 100, type: WidthType.PERCENTAGE },
  rows: [
    new TableRow({
      tableHeader: true,
      children: [
        cell("Bảng / Trường D1", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 24 }),
        cell("Thiệp A TRƯỚC Cron", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 19 }),
        cell("Thiệp A SAU Cron thật", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 21 }),
        cell("Thiệp B TRƯỚC Cron", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 18 }),
        cell("Thiệp B SAU Cron thật", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 18 }),
      ],
    }),
    ...beforeAfterRows.map(
      ([f, a1, a2, b1, b2]) =>
        new TableRow({
          children: [
            cell(f, { bold: true }),
            cell(a1),
            cell(a2, { bold: true, color: PASS_HEX }),
            cell(b1),
            cell(b2, { bold: true, color: PRIMARY_HEX }),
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
          spacing: { after: 55 },
          children: [
            new TextRun({
              text: "BÁO CÁO NGHIỆM THU HOÀN THIỆN GATE C5 — CRON THẬT & ĐA TENANT",
              bold: true,
              size: 28,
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
          "Bổ sung đầy đủ các bằng chứng còn thiếu theo review C5 của Dot trên Cloudflare Remote Preview (gói miễn phí, 100% dữ liệu giả): (1) hai thiệp giả A/B đúng hạn & gia hạn giữ link cũ, (2) lần chạy Cron thật lúc 16:15:01Z UTC kèm log scheduled_lifecycle_cleanup_completed và bảng đếm D1 trước/sau, (3) phân quyền 2 studio/tenant độc lập (13/13 chặn chéo 403) cùng cơ chế đăng nhập lại an toàn qua file local gitignore, (4) nêu rõ PUBLIC_INVITE_ORIGIN còn hostname ví dụ.",
        ),

        h1("1. Hạ Tầng Preview & Ghi Chú PUBLIC_INVITE_ORIGIN"),
        bullet("GitHub chính duy nhất: ", "https://github.com/hoangtunf2/thiep.git | Nhánh: feat/c5-remote-preview (chưa merge main)"),
        bullet("Cloudflare & D1: ", "hoangtunf2@gmail.com | Account ID: b121ca62de439f52e94e7f9f9d785a3d | Worker: https://wedding-core-preview.wedding-core.workers.dev | D1: wedding-core-preview-db (ce24ad89-5afb-4156-9100-a372b8a21e8c, APAC/HKG, 5/5 migrations ✅)"),
        bullet("Ghi chú PUBLIC_INVITE_ORIGIN: ", "Hiện vẫn cấu hình hostname ví dụ https://wedding-templates.example.workers.dev — chưa có web khách mời thương mại (chưa mở Gate T0). /smoke chỉ là trang test API kỹ thuật."),

        h1("2. Kiểm Chứng Hai Thiệp A/B Đúng Hạn (Trước Cron)"),
        bullet("Thiệp A (wed_aaf48f00-c7db-4d65-970c-1272388b3742): ", "Đặt hạn ngắn 2026-12-29T16:06:25.000Z qua PATCH /expiry (confirmShorten=true). Tại 16:06:32.000Z UTC (sau hạn, trước Cron): resolve=404 (0 PII), open=404, rsvp=404, wish=404, gia hạn muộn=410 WEDDING_EXPIRED — PASS."),
        bullet("Thiệp B (wed_412429a8-8992-468e-90ba-fa4784599f13): ", "Gia hạn +10 ngày lên 2027-01-23T16:05:27.317Z, giữ nguyên token cũ. Tại 16:06:32.000Z UTC: resolve=200, open=200, rsvp=200, wish=201 — PASS."),

        h1("3. Bằng Chứng Lần Chạy Cron Thật Của Cloudflare (16:15:01Z UTC)"),
        bullet("Timestamp & Hiệu năng (wrangler tail --env preview --format json): ", "scheduledTime = 2026-12-29T16:15:01.000Z (1798560901000) | log timestamp = 2026-12-29T16:15:02.308Z | outcome = ok | cpuTime = 5 ms (đạt ngưỡng Free Tier <=10ms) | wallTime = 929 ms | exceptions = []."),
        bullet("Log nguyên văn: ", "{\"message\":\"scheduled_lifecycle_cleanup_completed\",\"cron\":\"*/15 * * * *\",\"deletedBuckets\":6,\"deletedSessions\":0,\"purgedArchivedWeddings\":0,\"purgedExpiredWeddings\":1}"),
        cronTable,
        p(
          "Xác minh API hậu-Cron: Thiệp A trả fullPurgedAt=2026-12-29T16:15:01.387Z, title=[PURGED], events/revisions/media=0, PATCH=410 WEDDING_PURGED, resolve=404. Thiệp B còn nguyên vẹn và token cũ vẫn resolve=200 (giữ đủ RSVP).",
          { bold: true, color: PASS_HEX },
        ),

        h1("4. Phân Quyền Hai Tenant Độc Lập & Đăng Nhập Thử Nghiệm An Toàn"),
        bullet("Hai tài khoản studio độc lập: ", "Tenant A (studio-tenant-a@example.invalid, bootstrap 201 + lần 2 tự khóa 403) và Tenant B (studio-tenant-b@example.invalid, tạo qua POST /admin/auth/users có xác thực -> 201)."),
        bullet("Chặn truy cập chéo 13/13 (HTTP 403 FORBIDDEN): ", "Tenant A -> B (8 endpoint: GET/PATCH wedding, POST event, GET guests, PATCH expiry, GET export, deliveries/preview, scoped cleanup) và Tenant B -> A (5 endpoint) đều bị chặn 403; GET /admin/weddings lọc đúng từng tenant."),
        bullet("Đăng nhập lại an toàn sau bootstrap: ", "Cả Tenant A & B đều đăng nhập lặp lại thành công (POST /login=200, GET /me=200) trước và sau Cron từ file cục bộ đã gitignore (.env.preview.local); không ghi mật khẩu hay token vào repo/log/chat."),
        bullet("Hồi quy local & điểm dừng: ", "npm run typecheck PASS, npm test PASS (21/21 suites, 76/76 tests). Chưa merge main, chưa dùng dữ liệu thật, chưa mua dịch vụ hay triển khai UI/template."),
      ],
    },
  ],
});

const outPath = path.resolve(import.meta.dirname, "../docs/HANDOFF_DOT_C5_REMOTE_PREVIEW.docx");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
const buffer = await Packer.toBuffer(doc);
fs.writeFileSync(outPath, buffer);
console.log(`Generated updated C5 Word report: ${outPath} (${buffer.byteLength} bytes)`);
