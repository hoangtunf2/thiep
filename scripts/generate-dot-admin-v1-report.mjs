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

const CODE_SHA = "0f875f2c3f9a302f6d3637e44fe89b51b0093277";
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
        cell("Lỗi Dot R1", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 18 }),
        cell("Khắc phục (chỉ frontend admin/)", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 48 }),
        cell("Xác minh", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 24 }),
        cell("KQ", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 10 }),
      ],
    }),
    new TableRow({
      children: [
        cell("P0-1: Form tạo thiệp mất dữ liệu trước đọc input", { bold: true }),
        cell("Chụp toàn bộ payload trước render(), quản lý qua state.createForm, giữ nguyên giá trị khi API lỗi và khóa submit lặp."),
        cell("Chrome E2E tạo thiệp thật ui-create-77f0c1 qua modal UI."),
        cell("PASS", { bold: true, color: PASS_HEX }),
      ],
    }),
    new TableRow({
      children: [
        cell("P0-2: Rò rỉ CSV / strategy / page khi đổi A -> B", { bold: true }),
        cell("Reset toàn bộ state theo weddingId khi đổi thiệp; ràng buộc preview+commit theo (weddingId, csv, strategy), đổi dữ liệu bắt xem trước lại."),
        cell("Unit test + Chrome E2E đổi A -> B xóa trắng CSV & khóa nút Commit khi sửa."),
        cell("PASS", { bold: true, color: PASS_HEX }),
      ],
    }),
    new TableRow({
      children: [
        cell("P0-3: Response đến muộn / stale 401 / logout lỗi mạng", { bold: true }),
        cell("Thêm sessionGeneration đơn điệu + AbortController + requestGeneration; bỏ qua 401 cũ của phiên trước; logout xóa token ngay lập tức dù offline."),
        cell("Unit test stale 401 không xóa phiên mới & logout khi offline vẫn sạch."),
        cell("PASS", { bold: true, color: PASS_HEX }),
      ],
    }),
    new TableRow({
      children: [
        cell("P1: KPI cap 15 / lỗi=0, bulk share >50, Maps URL", { bold: true }),
        cell("KPI tổng hợp đủ mọi thiệp (không cắt 15), báo 'Không xác định' khi lỗi tải; bulk share duyệt đủ mọi trang (>50) chia lô 50; thêm nút Chỉ đường Google Maps URL ngoài."),
        cell("Unit test 16 thiệp (OK & lỗi API), 55 khách (50+5), Maps URL & Chrome E2E."),
        cell("PASS", { bold: true, color: PASS_HEX }),
      ],
    }),
    new TableRow({
      children: [
        cell("Quản lý tài khoản & User riêng cho Hoàng", { bold: true }),
        cell("Thêm màn Quản lý tài khoản (chỉ studio_admin), gọi /admin/auth/users, mặc định quyền tối thiểu couple_viewer + checkbox xác nhận. Tạo hoang-preview@example.invalid lưu trong .env.preview.local."),
        cell("Chrome E2E chụp 08-admin-users-desktop.png + đăng nhập/xuất tài khoản Hoàng."),
        cell("PASS", { bold: true, color: PASS_HEX }),
      ],
    }),
  ],
});

const concTable = new Table({
  width: { size: 100, type: WidthType.PERCENTAGE },
  rows: [
    new TableRow({
      tableHeader: true,
      children: [
        cell("Thiệp hoạt động", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 18 }),
        cell("Concurrency", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 14 }),
        cell("Requests", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 14 }),
        cell("2xx / 429 / 5xx", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 20 }),
        cell("p50 / p95 / max", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 24 }),
        cell("KQ", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 10 }),
      ],
    }),
    new TableRow({
      children: [cell("10 thiệp"), cell("3"), cell("30"), cell("30 / 0 / 0"), cell("312 / 598 / 756 ms"), cell("PASS", { bold: true, color: PASS_HEX })],
    }),
    new TableRow({
      children: [cell("10 thiệp"), cell("5"), cell("30"), cell("30 / 0 / 0"), cell("324 / 437 / 473 ms"), cell("PASS", { bold: true, color: PASS_HEX })],
    }),
    new TableRow({
      children: [cell("10 thiệp"), cell("10"), cell("30"), cell("30 / 0 / 0"), cell("311 / 545 / 629 ms"), cell("PASS", { bold: true, color: PASS_HEX })],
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
              text: "BÁO CÁO NGHIỆM THU WEDDING ADMIN V1 — VÒNG 2 (FIX REVIEW R1)",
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
          "Khắc phục toàn bộ 3 lỗi P0, 1 lỗi P1 và bổ sung màn Quản lý tài khoản cho studio_admin cùng tài khoản thử nghiệm riêng cho Hoàng. Core C5, API /api/v1, CORS allowlist, hạn 15 ngày và Cron */15 giữ nguyên tuyệt đối; chưa merge main, chưa bật gửi thật, chưa mua dịch vụ.",
        ),

        h1("1. Thông Tin Bàn Giao & Cách Đăng Nhập An Toàn"),
        bullet("Repository chính duy nhất: ", "https://github.com/hoangtunf2/thiep.git | Nhánh: feat/admin-v1"),
        bullet("Commit mã nguồn, test & ảnh vòng 2: ", CODE_SHA),
        bullet("Link Web Admin Preview: ", "https://wedding-admin-preview.wedding-core.workers.dev (Version ebd91ef7, chỉ có env.ASSETS, 0 D1, 0 secret, run_worker_first=true)"),
        bullet("Tài khoản thử riêng cho Hoàng: ", "hoang-preview@example.invalid (role studio_admin), lưu cục bộ duy nhất trong file đã gitignore .env.preview.local (PREVIEW_HOANG_EMAIL / PREVIEW_HOANG_PASSWORD) — không commit/gửi mật khẩu ra repo/log/chat."),

        h1("2. Bảng Đối Chiếu Khắc Phục Review Vòng 1"),
        fixTable,

        h1("3. Kết Quả Test Tự Động, Chrome E2E & Đo Tải Tăng Concurrency"),
        bullet("Build & Regression: ", "admin typecheck PASS, admin unit test 6/6 PASS, admin vite build PASS (19.64 kB gzip); Core typecheck PASS & 21/21 suites (76/76 tests) PASS."),
        bullet("Chrome E2E thực tế: ", "0 lỗi console, 0 lỗi CSP, 0 exception, localStorage=0, sessionStorage=0; đã lưu 8 ảnh màn hình tại docs/screenshots/01..08-*.png."),
        concTable,
        p(
          "Ghi chú trung thực: Bảng trên đo tải tăng concurrency có kiểm soát (c=3/5/10, 30 req/mức) trên 10 thiệp đang hoạt động trong giới hạn Free Tier, giữ nguyên rate limit; chưa chạy stress test tải lớn production.",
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
console.log(`Generated Round 2 Admin V1 Word report: ${outPath} (${buffer.byteLength} bytes)`);
