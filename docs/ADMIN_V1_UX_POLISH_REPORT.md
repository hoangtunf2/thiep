# Báo Cáo Bàn Giao (Vòng 2) — Wedding Admin V1 UX Polish & Khắc Phục Lỗi Chặn P0

- **Repository duy nhất:** `https://github.com/hoangtunf2/thiep.git` (không push `backup`, không merge `main`)
- **Nhánh:** `feat/admin-v1-ux-polish`
- **Code Commit SHA:** `12f9d2c`
- **Live Admin Preview:** `https://wedding-admin-preview.wedding-core.workers.dev` (Worker Version `3f5eecac-87a0-4ee5-beb5-9bb9702206ab`, chỉ gắn `env.ASSETS`, 0 D1, 0 secrets, strict CSP `script-src 'self'; style-src 'self'`)
- **Live Core API Preview:** `https://wedding-core-preview.wedding-core.workers.dev` (giữ nguyên 100%, 0 thay đổi backend / D1 / Cron)
- **Phạm vi dữ liệu:** 100% dữ liệu giả lập (synthetic), chưa gửi SMS/Messenger thật, không giao diện thiệp khách mời.

---

## 1. Đã đóng dứt điểm lỗi chặn P0 (`Lưu nháp → Phát hành`)

- **Nguyên nhân cũ (`admin/src/main.ts`):** `btn-publish-wedding` gọi `await saveCurrentWeddingDraft()` xong mới lấy `sessionGeneration`, nên nếu người dùng logout/login phiên 2 hoặc đổi thiệp A → B trong lúc đang lưu A thì `publishWedding(A)` vẫn có thể chạy dưới phiên 2.
- **Biện pháp sửa triệt để (`12f9d2c`):**
  1. Bổ sung `opts?: { expectedSessionGen?: number; signal?: AbortSignal }` vào `adminApi.patchWedding` và `adminApi.publishWedding` (`admin/src/api.ts`) để tầng HTTP tự hủy (`isAborted: true`, **0 `fetch` calls**) nếu `sessionGeneration` đã thay đổi.
  2. Tách quy trình bảo vệ vào helper `executePublishWeddingGuarded` (`admin/src/app-helpers.ts`):
     - **Bắt ngữ cảnh trước mọi `await`** (`startSessionGen`, `weddingId`, `draftMutationVersion`).
     - `saveCurrentWeddingDraft` trả kết quả cụ thể (`SaveDraftOutcome`: `ok`, `savedDraftVersion`, `hasNewerEdits`, `abortedByContext`) và **không xóa cờ `hasUnsavedChanges`** nếu người dùng gõ thêm chỉnh sửa mới trong lúc đang lưu.
     - Kiểm tra lại ngữ cảnh (đúng phiên, đúng thiệp, lưu thành công, không có sửa đổi mới phát sinh) trước khi gọi `publishWedding`.
  3. **Khóa nút & chống nhấn lặp:** Thêm `state.publishingWedding`, vô hiệu hóa nút `Lưu nháp` / `Xem trước dữ liệu` / `Phát hành` trong lúc xử lý.
- **Unit tests bổ sung (`admin/tests/admin-unit.test.ts` — 13/13 PASS):**
  - Đổi phiên (logout/login phiên 2) trong lúc đang lưu A → trả `aborted_context`, **0 lời gọi `publishWedding`**, **0 `fetch`**.
  - Đổi thiệp A → B trong lúc đang lưu A → trả `aborted_context`, không gọi `publishWedding(A)`.
  - Lưu nháp thất bại → trả `save_failed`, không gọi `publishWedding`.
  - Gõ sửa đổi mới trong lúc đang lưu → trả `newer_edits_pending`, giữ nguyên sửa đổi mới và không phát hành nhầm bản cũ.
  - Ngữ cảnh hợp lệ & không đổi → gọi `publishWedding("wed_A", startSessionGen)` đúng 1 lần.

---

## 2. Chỉnh nét thô theo hướng Studio cao cấp (Desktop `1366×768` & `1440×900`)

| Hạng mục | Đã tinh chỉnh (`12f9d2c`) |
|----------|---------------------------|
| **Tối ưu Desktop-first** | Tập trung kiểm thử trên **Desktop `1366×768` và `1440×900`**. Trang Tổng quan ưu tiên danh sách thiệp, tìm kiếm, lọc và lối tắt **Sắp hết hạn** lên ngay đầu trang. |
| **Sidebar & CTA duy nhất** | Thu gọn sidebar còn **`228px`** (chuẩn `220–232px`). Bỏ nút đỏ `+ Tạo thiệp` lặp ở sidebar — **mỗi màn hình chỉ có duy nhất 1 CTA chính màu đỏ rượu (`#9F1239`)**. |
| **Header chi tiết không lặp** | Topbar dùng **breadcrumb nhẹ** (`← Thiệp cưới / {Tiêu đề thiệp}`); **Tên cặp đôi** làm tiêu đề `<h1>` duy nhất, trạng thái và thời hạn nằm ngay bên dưới. |
| **Phân cấp thị giác cao cấp** | Giảm khung viền/bóng (`--shadow-xs: none`), **xóa toàn bộ dải gradient trên KPI**, nén 4 KPI thành **1 dải gọn (`.kpi-strip`)**, dùng nền kem dịu `#FAF8F5` + thẻ trắng `#FFFFFF`, chữ navy `#1E293B`, bo góc `8–12px`, icon đồng bộ `16–18px`. |
| **Nhập khách 3 bước tinh gọn** | Thay 3 card lớn bằng **stepper ngang nhỏ gọn (`.stepper-compact`)**, **chỉ hiện duy nhất 1 CTA bước tiếp theo** (`Kiểm tra danh sách` → `Xác nhận tạo link mời`, không bày nhiều nút tối/đỏ cùng lúc), đặt bảng xem trước ngay bên dưới. |
| **Nút xem trước trung thực** | Đổi nhãn thành **`Xem trước dữ liệu`** (vì chưa có template thiệp khách mời). |
| **Phản hồi đầy đủ & phân trang thật** | Dải 5 chỉ số phân biệt rõ **`khách` và `người dự tiệc`**, bổ sung cột **`Chờ trả lời`** (tính từ tổng khách mời thực tế), và hỗ trợ **phân trang thật** (`← Trang trước` / `Trang sau →`, `Trang X / Y`) cho cả Xác nhận tham dự và Lời chúc. |

---

## 3. Kết quả kiểm thử & Ảnh chụp Desktop

- **Admin (`admin/`):** `tsc --noEmit` **0 lỗi**, `vitest run` **13/13 tests PASS**, `vite build` **PASS** (`index-FaqXbfwX.css` 19.74 kB, `index-CGlL61SK.js` 105.22 kB).
- **Core API (gốc repo):** `tsc --noEmit` **0 lỗi**, `vitest run` **21/21 file, 76/76 tests PASS**.
- **Chrome Headless E2E (`scripts/admin-v1-browser-e2e.mjs`) trên `wedding-admin-preview`:**
  - Desktop **`1366×768`** & **`1440×900`**: `overflow = false`, `bodyFont = 15px`, `minBtnHeight = 44px`, `sidebar = 228px`, đúng 1 `.btn-primary` trên Dashboard, 0 lỗi console, 0 exception, `localStorage = 0`, `sessionStorage = 0`.
  - Ảnh Desktop mới lưu tại `docs/screenshots/after/`: `01-login-desktop.png`, `03-dashboard-desktop.png` (`1366×768`), `03-dashboard-1440x900.png` (`1440×900`), `04-detail-couple-desktop.png`, `05-detail-expiry-desktop.png`, `06-detail-guests-desktop.png`, `07-detail-responses-desktop.png`, `08-admin-users-desktop.png`.
