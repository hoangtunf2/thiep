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

const FIX_SHA = process.env.R5_FIX_SHA || "bf359ae4fa8af2d63f9c5511997deb99944938db";
const BUNDLE_INFO = process.env.BUNDLE_INFO || "Total Upload: 1017.12 KiB / gzip: 169.31 KiB";
const BORDER_COLOR = "CBD5E1";
const PRIMARY_HEX = "1E3A5F";
const ACCENT_BG = "EFF6FF";
const PASS_HEX = "15803D";

function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 260, after: 110 },
    children: [new TextRun({ text, bold: true, size: 28, color: PRIMARY_HEX, font: "Segoe UI" })],
  });
}

function p(text, opts) {
  return new Paragraph({
    spacing: { after: 95 },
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
        cell("Nhóm lỗi R5", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 18 }),
        cell("File / Migration chính", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 24 }),
        cell("Khắc phục & Kết quả xác minh", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 48 }),
        cell("Kết quả", { bold: true, shade: ACCENT_BG, color: PRIMARY_HEX, widthPct: 10 }),
      ],
    }),
    new TableRow({
      children: [
        cell("P0-1a: In-flight Public Open", { bold: true }),
        cell("src/domain/invitations/service.ts (recordExplicitInvitationOpen)"),
        cell("Gắn SQL commit-time guard trực tiếp vào UPDATE invitation_tokens kiểm tra live UTC SQLite (token/wedding expires_at > 'now', revoked_at IS NULL, guest active, wedding published & purged_at IS NULL, event thuộc published revision). Kiểm tra meta.changes === 0 trả { ok: false }, không ghi last_opened_at. Output Dot R5: open after deadline true false false."),
        cell("PASS", { bold: true, color: PASS_HEX }),
      ],
    }),
    new TableRow({
      children: [
        cell("P0-1b: In-flight Public Resolve", { bold: true }),
        cell("src/domain/invitations/service.ts (buildPublicInvitationDto); src/routes/public-invites.ts"),
        cell("Thêm câu SQL fail-closed sau khi đọc rsvps để tái xác minh live UTC deadline, revocation, guest active và event scope trước khi trả JSON DTO. Nếu không còn hợp lệ trả null -> HTTP 404 INVITATION_NOT_FOUND với 0 byte PII. Output Dot R5: resolve after deadline true 404 false."),
        cell("PASS", { bold: true, color: PASS_HEX }),
      ],
    }),
    new TableRow({
      children: [
        cell("P0-1c: In-flight Admin PATCH & Writes", { bold: true }),
        cell("src/routes/admin-weddings.ts; src/domain/invitations/service.ts; src/security/validation.ts"),
        cell("Thêm live UTC expires_at > 'now' vào UPDATE weddings (cấm sửa nội dung kể cả gửi kèm status='archived'), events, media và toàn bộ batch issue/reissue token. Khi meta.changes === 0 trả 410 WEDDING_EXPIRED/WEDDING_PURGED và không ghi audit. Sửa lỗi Zod 4 .partial() giữ default trong updateWeddingSchema. Output Dot R5: patch after deadline true 410 Wedding r5-expire-patch."),
        cell("PASS", { bold: true, color: PASS_HEX }),
      ],
    }),
    new TableRow({
      children: [
        cell("P0-2: Staged Archive vs Expiry Cleanup", { bold: true }),
        cell("migrations/0005_staged_purge_tombstone.sql; src/security/rate-limit.ts; src/db/types.ts; src/domain/weddings/service.ts"),
        cell("Thêm cột full_purged_at + partial index idx_weddings_expiry_full_purge. Tách rõ Stage 1 (archive-retention, dùng purged_at IS NULL, giữ tương thích R4) và Stage 2 (full 15-day expiry wipe, dùng full_purged_at IS NULL độc lập với purged_at). Stage 2 xóa nguyên tử toàn bộ guest/events/revisions/media và tombstone [PURGED]. Output Dot R5: archive-first then expires [PURGED] false 0 0."),
        cell("PASS", { bold: true, color: PASS_HEX }),
      ],
    }),
    new TableRow({
      children: [
        cell("Scrub PII Tombstone (slug & audit)", { bold: true }),
        cell("src/routes/admin-weddings.ts; src/security/rate-limit.ts"),
        cell("POST /admin/weddings không còn ghi couple slug vào audit_events (wedding.created). Stage 2 full expiry wipe đồng thời scrub weddings.slug -> 'purged-<id>' và scrub metadata wedding.created cũ trong cùng batch nguyên tử. Đã xác nhận qua suite hồi quy R5 (6/6 PASS)."),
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
          spacing: { after: 60 },
          children: [
            new TextRun({
              text: "BÁO CÁO NGHIỆM THU VÒNG 6 — FIX REVIEW R5 (IN-FLIGHT DEADLINE & STAGED PURGE)",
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
          "Báo cáo khắc phục hoàn toàn cả 2 nhóm lỗi P0 từ vòng review 5 (origin/review/dot-c8946b4) cùng ghi chú scrub PII trong weddings.slug và audit_events trên repository chính thức hoangtunf2/thiep. Giữ nguyên phạm vi Wedding Core local (Gates C0–C5), chưa merge main, chưa deploy Cloudflare Remote Preview, chưa mở wedding-templates (T0).",
        ),

        h1("1. Thông Tin Commit & Kết Quả Kiểm Thử Tuần Tự"),
        bullet("Repository GitHub chính thức: ", "https://github.com/hoangtunf2/thiep.git (repo cũ Hoang1632/thi-p khóa push dự phòng)"),
        bullet("Nhánh bàn giao vòng 6: ", "fix/dot-review-c8946b4 (tách từ c8946b4, chưa merge main)"),
        bullet("Commit mã nguồn & test: ", FIX_SHA),
        bullet("npm ci & npm run typecheck: ", "PASS (0 vulnerabilities, 0 lỗi TypeScript)"),
        bullet("wrangler d1 migrations apply DB --local -y: ", "PASS (0005_staged_purge_tombstone.sql — 3 lệnh SQL ✅)"),
        bullet("npm test (64 test cũ + 4 test Dot R5 + 6 test hồi quy R5): ", "PASS — 20/20 suites, 74/74 tests"),
        bullet("npm test -- tests/e2e/dot-review-round5.test.ts: ", "PASS — 4/4 tests (nguyên văn 100%, MATCH_VERBATIM=True)"),
        bullet("npm run deploy:dry-run: ", `PASS (${BUNDLE_INFO})`),
        bullet("Cloudflare Remote Preview / Gate T0: ", "NOT RUN — chờ Dot nghiệm thu vòng 6 & Hoàng phê duyệt"),

        h1("2. Bảng Tổng Hợp Khắc Phục Theo Từng Hạng Mục Review Vòng 5"),
        summaryTable,

        h1("3. Bằng Chứng Test Nguyên Văn (Dot Round 5 & Hồi Quy Bổ Sung)"),
        bullet("R5 Test 1 (in-flight public open): ", "open after deadline true false false — PASS"),
        bullet("R5 Test 2 (in-flight public resolve): ", "resolve after deadline true 404 false — PASS"),
        bullet("R5 Test 3 (in-flight admin PATCH): ", "patch after deadline true 410 Wedding r5-expire-patch — PASS"),
        bullet("R5 Test 4 (archive-first then expires): ", "archive-first then expires [PURGED] false 0 0 — PASS"),
        bullet(
          "6 Test hồi quy mới (dot-review-round5-regressions.test.ts): ",
          "Stage 1→Stage 2 + scrub slug/audit + idempotency; Expiry-before-Archive; Stage 2 batch failure rollback & retry; Concurrent extension bảo vệ khỏi cleanup; Mixed content+archive PATCH bị chặn 410 trong khi pure archive 200; In-flight resolve token revocation trả 404/0 PII — 6/6 PASS.",
        ),

        h1("4. Ghi Chú Chính Sách Migration & Remote Gate"),
        bullet(
          "Migration 0005_staged_purge_tombstone.sql: ",
          "Cột full_purged_at mặc định NULL nên tương thích an toàn cả DB mới (fresh preview) lẫn DB đã chạy qua 0001–0004.",
        ),
        bullet(
          "R2 Storage, Cron Free Tier & D1 Time Travel: ",
          "Core V1 hiện mới quản lý metadata media_assets trên D1. Khi gắn R2 ở giai đoạn sau sẽ bổ sung job xóa object R2 có retry và signed URL có TTL <= wedding.expires_at. Toàn bộ thao tác remote Cloudflare vẫn bị khóa cho đến khi Dot chốt đạt và Hoàng duyệt.",
        ),
        p(
          "Lệnh kiểm thử cho Dot: git fetch origin && git checkout fix/dot-review-c8946b4 && npm ci && npm run typecheck && npm run db:migrate:local -- -y && npm test && npm test -- tests/e2e/dot-review-round5.test.ts && npm run deploy:dry-run",
          { bold: true, color: PRIMARY_HEX },
        ),
      ],
    },
  ],
});

const outPath = path.resolve(import.meta.dirname, "../docs/HANDOFF_DOT_FIX_c8946b4.docx");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
const buffer = await Packer.toBuffer(doc);
fs.writeFileSync(outPath, buffer);
console.log(`Generated Round 6 Word report for Dot: ${outPath} (${buffer.byteLength} bytes)`);
