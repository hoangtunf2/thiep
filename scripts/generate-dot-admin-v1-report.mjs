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

const CODE_SHA = "76e0d5afbd9832d24d01a52ed7136209712200dd";
const BORDER_COLOR = "CBD5E1";
const PRIMARY_HEX = "1E3A5F";
const ACCENT_BG = "EFF6FF";
const PASS_HEX = "15803D";

function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 220, after: 90 },
    children: [new TextRun({ text, bold: true, size: 26, color: PRIMARY_HEX, font: "Segoe UI" })],
  });
}

function p(text, opts) {
  return new Paragraph({
    spacing: { after: 80 },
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

const loadTable = new Table({
  width: { size: 100, type: WidthType.PERCENTAGE },
  rows: [
    new TableRow({
      tableHeader: true,
      children: [
        cell("Cấp đo tải", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 16 }),
        cell("Số thiệp", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 12 }),
        cell("Requests", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 12 }),
        cell("2xx / 429 / 5xx", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 20 }),
        cell("Latency p50", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 14 }),
        cell("Latency p95", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 14 }),
        cell("Kết quả", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 12 }),
      ],
    }),
    new TableRow({
      children: [
        cell("Cấp 1", { bold: true }),
        cell("1 thiệp"),
        cell("15"),
        cell("15 / 0 / 0"),
        cell("274 ms"),
        cell("640 ms"),
        cell("PASS", { bold: true, color: PASS_HEX }),
      ],
    }),
    new TableRow({
      children: [
        cell("Cấp 2", { bold: true }),
        cell("5 thiệp"),
        cell("30"),
        cell("30 / 0 / 0"),
        cell("269 ms"),
        cell("454 ms"),
        cell("PASS", { bold: true, color: PASS_HEX }),
      ],
    }),
    new TableRow({
      children: [
        cell("Cấp 3", { bold: true }),
        cell("10 thiệp"),
        cell("45"),
        cell("45 / 0 / 0"),
        cell("270 ms"),
        cell("424 ms"),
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
          spacing: { after: 55 },
          children: [
            new TextRun({
              text: "BÁO CÁO NGHIỆM THU WEDDING ADMIN V1 — PREVIEW DỮ LIỆU GIẢ",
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
          "Bàn giao ứng dụng web quản trị độc lập Wedding Admin V1 (thư mục admin/, Worker static riêng wedding-admin-preview) kết nối 100% API thật tới wedding-core-preview trên tài khoản Cloudflare mới (gói miễn phí, dữ liệu giả). Chưa làm giao diện thiệp khách mời (T0), chưa merge main, chưa bật gửi tin thật, chưa mua dịch vụ.",
        ),

        h1("1. Thông Tin Bàn Giao, Kiến Trúc & Đăng Nhập An Toàn"),
        bullet("Repository chính duy nhất: ", "https://github.com/hoangtunf2/thiep.git | Nhánh: feat/admin-v1 (tách từ 0283a6b)"),
        bullet("Commit mã nguồn, test & ảnh chụp: ", CODE_SHA),
        bullet("Link Web Admin Preview: ", "https://wedding-admin-preview.wedding-core.workers.dev (Worker static chỉ có env.ASSETS, 0 D1, 0 secret, run_worker_first=true)"),
        bullet("Core API Preview: ", "https://wedding-core-preview.wedding-core.workers.dev (chỉ bổ sung đúng origin Admin vào CORS_ALLOWED_ORIGINS, không wildcard, giữ nguyên toàn bộ /api/v1 và Cron */15 * * * *)"),
        bullet("Bảo mật phiên & Header: ", "Bearer token chỉ lưu trong RAM trình duyệt (0 localStorage, 0 sessionStorage); header CSP chặt (script-src 'self'), Cache-Control: no-store, Referrer-Policy: no-referrer, X-Robots-Tag: noindex, nofollow, X-Frame-Options: DENY; đăng xuất hoặc gặp 401 xóa sạch state."),
        bullet("Cách đăng nhập an toàn: ", "Mở link preview và đăng nhập bằng tài khoản thử nghiệm (studio-tenant-a@example.invalid / studio-tenant-b@example.invalid) lưu cục bộ trong file đã gitignore .env.preview.local — không ghi mật khẩu/token vào repo hay chat."),

        h1("2. Chức Năng Đã Hoàn Thiện & Kiểm Chứng"),
        bullet("Auth & Dashboard: ", "Đăng nhập/đăng xuất thật, kiểm tra quyền /auth/me, thống kê thật số thiệp/khách/RSVP/thiệp sắp hết hạn, tìm kiếm & lọc 7 trạng thái."),
        bullet("Thiệp, Hai họ, Sự kiện & Hạn 15 ngày: ", "Tạo/sửa thiệp, nhà trai/nhà gái, sự kiện, lưu nháp, Preview kỹ thuật (/preview), Publish kích hoạt hạn 15 ngày, gia hạn giữ link cũ, rút ngắn có xác nhận confirmShorten=true, tự khóa khi hết hạn hoặc [PURGED]."),
        bullet("Import CSV & Chia sẻ thủ công: ", "Xem trước báo lỗi từng dòng & trùng lặp, chống commit lặp (SHA-256 idempotencyKey), tạo/xoay/thu hồi/hiện link riêng, copy lời mời từng khách hoặc hàng loạt, đánh dấu shared_manually, ghi rõ nhãn Link kỹ thuật / chưa gửi thật."),
        bullet("RSVP, Lời chúc & Xuất CSV: ", "Xem tổng hợp RSVP theo sự kiện, danh sách lời chúc riêng tư, tải CSV UTF-8 BOM theo quyền, xử lý rõ loading/rỗng/lỗi mạng/401/403/409/410/429."),

        h1("3. Kết Quả Kiểm Thử Tự Động, Chrome E2E & Đo Tải 1 / 5 / 10 Thiệp"),
        bullet("Typecheck, Test & Build: ", "admin typecheck PASS, admin unit test 3/3 PASS, admin vite build PASS (15.90 kB gzip); Core typecheck PASS & hồi quy 21/21 suites (76/76 tests) PASS."),
        bullet("Chrome Headless E2E (Desktop 1440x900 & Mobile 390x844): ", "0 lỗi console, 0 lỗi CSP, 0 uncaught exceptions, 0 localStorage/sessionStorage suốt luồng Login -> Dashboard (>=10 thiệp) -> Chi tiết -> Hạn 15 ngày -> Import CSV -> RSVP/Export -> Logout. Đã lưu 7 ảnh màn hình tại docs/screenshots/01..07-*.png."),
        bullet("Kiểm tra cách ly & trùng lặp: ", "2 studio cách ly (Tenant B bị chặn 403), 10 thiệp giả hoạt động song song, import lặp idempotent 200 (0 trùng khách), gia hạn expiryVersion 1->2."),
        loadTable,
        p(
          "D1 Remote (APAC/HKG): 13 thiệp (12 hoạt động, 1 [PURGED]), 37 khách giả, dung lượng 475 KB / 500 MB Free Tier, sql_duration_ms = 0.517 ms, rows_read = 55, rows_written = 0. Không bỏ rate limit; sẵn sàng chờ Dot nghiệm thu trước khi dùng thật.",
          { italic: true, color: "334155" },
        ),
      ],
    },
  ],
});

const outPath = path.resolve(import.meta.dirname, "../docs/HANDOFF_DOT_ADMIN_V1.docx");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
const buffer = await Packer.toBuffer(doc);
fs.writeFileSync(outPath, buffer);
console.log(`Generated Admin V1 Word report: ${outPath} (${buffer.byteLength} bytes)`);
