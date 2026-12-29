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

const CODE_SHA = "4be2f9b";
const WORKER_VERSION = "b1d97d16-1d59-459b-bb94-d0c667540f34";
const BORDER_COLOR = "CBD5E1";
const PRIMARY_HEX = "9F1239";
const NAVY_HEX = "1E293B";
const ACCENT_BG = "FFF1F2";
const PASS_HEX = "15803D";

function h1(text) {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 220, after: 90 },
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
        color: opts?.color ?? NAVY_HEX,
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
    shading: opts?.fill ? { type: ShadingType.CLEAR, color: "auto", fill: opts.fill } : undefined,
    margins: { top: 80, bottom: 80, left: 110, right: 110 },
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
              text: "BÁO CÁO BÀN GIAO NGHIỆM THU — WEDDING ADMIN V1 UX POLISH",
              bold: true,
              size: 30,
              color: PRIMARY_HEX,
              font: "Segoe UI",
            }),
          ],
        }),
        p("Dành cho nhân viên studio không chuyên kỹ thuật — Đã kiểm thử thực tế trên Chrome (Desktop 1366×768 & Mobile 390×844)", {
          italic: true,
          color: "475569",
        }),

        h1("1. Thông tin bản bàn giao"),
        makeTable(
          ["Hạng mục", "Giá trị xác nhận"],
          [
            ["Repository duy nhất", "https://github.com/hoangtunf2/thiep.git (không push repo cũ backup)"],
            ["Nhánh Git", "feat/admin-v1-ux-polish (tách từ feat/admin-v1 @ 0793d2b, không merge main)"],
            ["Code Commit SHA", CODE_SHA],
            ["Live Admin Preview", `https://wedding-admin-preview.wedding-core.workers.dev (Version ${WORKER_VERSION})`],
            ["Bindings Admin Worker", "Chỉ gắn env.ASSETS (0 D1, 0 secrets, strict CSP script-src/style-src 'self')"],
            ["Live Core API Preview", "https://wedding-core-preview.wedding-core.workers.dev (giữ nguyên 100%, 0 thay đổi)"],
            ["Dữ liệu kiểm thử", "100% dữ liệu giả lập (synthetic), chưa gửi SMS/Messenger thật"],
          ],
        ),

        h1("2. Chi tiết 6 hạng mục cải tiến UI/UX theo góp ý của Dot"),
        makeTable(
          ["Khu vực", "Cải tiến đã hoàn thiện"],
          [
            [
              "1. Đăng nhập",
              "Bỏ API Endpoint và giải thích Bearer/RAM/localStorage khỏi luồng chính; thêm nút Hiện/Ẩn mật khẩu, nút Đăng nhập full-width, nhãn 'Môi trường thử nghiệm — chưa gửi thật'; gom thông tin kỹ thuật vào <details>Thông tin kỹ thuật (nâng cao)</details>.",
            ],
            [
              "2. Điều hướng & Tổng quan",
              "Sidebar rõ 3 mục (Tổng quan, Thiệp cưới, Tạo tài khoản cho quản trị viên + nút + Tạo thiệp); 4 thẻ KPI tiếng Việt; tìm kiếm + lọc trạng thái nằm gọn 1 hàng trên Desktop 1366×768; bảng ẩn slug và đổi nhãn vai trò tiếng Việt.",
            ],
            [
              "3. Chi tiết thiệp (6 tab)",
              "Header thống nhất (Lưu nháp / Xem trước / Phát hành) + nhãn 'Có thay đổi chưa lưu' + xác nhận trước khi rời trang. 6 tab thân thiện: Thông tin cặp đôi, Lịch cưới & địa điểm, Giao diện, Khách mời, Thời hạn thiệp, Phản hồi.",
            ],
            [
              "4. Khách mời & Nhập CSV",
              "Quy trình 3 bước rõ ràng (Tải danh sách → Kiểm tra danh sách → Xác nhận tạo link), nút Tải file CSV mẫu, form thêm 1 khách gọn; ẩn ô dán CSV thô, idempotencyKey và chiến lược trùng lặp vào <details>Tùy chọn nâng cao</details>. Giữ nguyên bảo vệ A→B (csvOpGen).",
            ],
            [
              "5. Thời hạn thiệp",
              "Chọn ngày giờ trực tiếp theo Giờ Việt Nam (UTC+7) bằng datetime-local, hiển thị khung so sánh Mốc cũ → Mốc mới trực quan, giữ xác nhận rút ngắn hạn; gom UTC & expiryVersion vào <details>.",
            ],
            [
              "6. Phản hồi & Tài khoản",
              "Thay thuật ngữ RSVP bằng 'Xác nhận tham dự', 4 thẻ thống kê + 4 sub-tab (Tham dự / Không tham dự / Chưa chắc / Lời chúc) + 1 dropdown và 1 nút Xuất danh sách. Đổi tên màn hình tài khoản thành 'Tạo tài khoản' trung thực theo API hiện có.",
            ],
          ],
        ),

        h1("3. Kết quả kiểm thử tự động & Responsive thực tế"),
        bullet("Admin Unit Tests & Build: ", "tsc --noEmit 0 lỗi; 11/11 unit tests PASS (giữ nguyên 10 test R1–R3 + bổ sung test chuyển đổi giờ VN UTC+7 và nhãn vai trò); vite build PASS.", ),
        bullet("Core API Regression: ", "tsc --noEmit 0 lỗi; 21/21 file, 76/76 tests PASS (0 thay đổi backend / D1 / Cron)."),
        bullet("Responsive 1366×768 & 390×844 (Chrome Headless E2E): ", "Toàn bộ màn hình đạt overflow = false, chữ thân bài 15px (chuẩn 14–16px), chiều cao nút tối thiểu 44px."),
        bullet("Bảo mật & CSP: ", "Đã chuyển toàn bộ style layout sang CSS thuần (tương thích strict style-src 'self'), 0 console error, 0 exception, localStorage = 0, sessionStorage = 0."),
        bullet("Google Maps chỉ đường: ", "Xác minh URL https://www.google.com/maps/dir/?api=1&destination=... mở tab mới trên cả Desktop & Mobile, không nhúng bản đồ và không dùng API key."),
        bullet("Tài khoản thử nghiệm: ", "Đã xác minh đăng xuất sạch và đăng nhập/đăng xuất thành công bằng tài khoản thử nghiệm Hoàng Studio (Preview)."),

        h1("4. Danh sách ảnh chụp đối chiếu Trước / Sau (trong repository)"),
        bullet("Ảnh Trước (docs/screenshots/before/): ", "01-login-desktop.png, 02-login-mobile.png, 03-dashboard-desktop.png, 04-detail-info-desktop.png, 05-detail-expiry-desktop.png, 06-detail-import-desktop.png, 07-detail-responses-desktop.png, 08-admin-users-desktop.png."),
        bullet("Ảnh Sau (docs/screenshots/after/): ", "01-login-desktop.png, 02-login-mobile.png, 03-dashboard-desktop.png, 04-detail-couple-desktop.png, 05-detail-expiry-desktop.png, 06-detail-guests-desktop.png, 07-detail-responses-desktop.png, 08-admin-users-desktop.png, 09-dashboard-mobile.png."),

        p("Kết luận: Sẵn sàng để Dot nghiệm thu UI/UX trên bản preview (không merge main, chưa bật gửi thật).", {
          bold: true,
          color: PASS_HEX,
        }),
      ],
    },
  ],
});

const outPath = path.resolve(process.cwd(), "docs/HANDOFF_DOT_ADMIN_V1_UX.docx");
const buf = await Packer.toBuffer(doc);
fs.writeFileSync(outPath, buf);
console.log(`Generated ${outPath} (${buf.length} bytes)`);
