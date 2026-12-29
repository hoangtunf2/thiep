# Báo Cáo Nghiệm Thu Wedding Admin V1 (Preview — Dữ Liệu Giả)

- **Ngày bàn giao:** 29/12/2026
- **Repository chính duy nhất:** `https://github.com/hoangtunf2/thiep.git` (repo cũ `Hoang1632/thi-p` khóa push)
- **Nhánh:** `feat/admin-v1` (tách từ `feat/c5-remote-preview` @ `0283a6b`; **chưa merge `main`**, **chưa bật gửi thật**, **chưa mua dịch vụ**, **chưa làm giao diện thiệp khách mời T0**)
- **Commit mã nguồn, test & ảnh màn hình:** `76e0d5afbd9832d24d01a52ed7136209712200dd` (`76e0d5a`)
- **Link Web Admin Preview:** `https://wedding-admin-preview.wedding-core.workers.dev`
- **Link Core API Preview:** `https://wedding-core-preview.wedding-core.workers.dev`

---

## 1. Kiến Trúc & Bảo Mật Đã Triển Khai

- **Tách hoàn toàn ứng dụng `admin/`** (Vite 6 + TypeScript strict, bundle JS chỉ `15.90 kB gzip`, CSS `2.16 kB gzip`).
- **Worker static độc lập `wedding-admin-preview`** trên Cloudflare mới (`account_id: b121ca62de439f52e94e7f9f9d785a3d`, gói miễn phí):
  - Chỉ có duy nhất binding `env.ASSETS` (`run_worker_first: true`) — **0 binding D1, 0 secret nhúng trong Admin**.
  - `admin/worker.ts` gắn đầy đủ header bảo mật cho mọi response:
    - `Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https:; font-src 'self'; connect-src 'self' https://wedding-core-preview.wedding-core.workers.dev ...; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'`
    - `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `X-Robots-Tag: noindex, nofollow`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`.
- **Quản lý phiên an toàn (`admin/src/api.ts`):**
  - Bearer token **chỉ lưu trong bộ nhớ RAM (in-memory closure)** — tuyệt đối không dùng `localStorage`, `sessionStorage` hay cookie plaintext, không log token/PII.
  - Khi bấm **Đăng xuất** hoặc nhận **`HTTP 401`**, gọi `POST /api/v1/admin/auth/logout`, xóa sạch toàn bộ state trong RAM và đưa về màn đăng nhập.
- **Core giữ nguyên toàn bộ API `/api/v1` và lịch Cron `*/15 * * * *`:**
  - Chỉ bổ sung đúng origin `https://wedding-admin-preview.wedding-core.workers.dev` (và `http://localhost:5173` cho dev cục bộ) vào `CORS_ALLOWED_ORIGINS` của `env.preview` — **không wildcard**.

---

## 2. Cách Đăng Nhập An Toàn (Không Lộ Mật Khẩu / Token)

- Thông tin tài khoản thử nghiệm dữ liệu giả (`studio-tenant-a@example.invalid` và `studio-tenant-b@example.invalid`) chỉ được lưu cục bộ trong file đã gitignore **`.env.preview.local`** trên máy Hoàng (khớp rule `.env.*` trong `.gitignore`, không commit vào GitHub, không in vào log/chat).
- Để đăng nhập web preview: mở `https://wedding-admin-preview.wedding-core.workers.dev`, nhập email và mật khẩu từ `.env.preview.local`. Sau khi đóng tab hoặc tải lại trang, phiên trong RAM tự xóa sạch.

---

## 3. Đầy Đủ Chức Năng Đã Kiểm Chứng (100% API Thật, Không Mock)

1. **Đăng nhập / Đăng xuất & Dashboard:** Kiểm tra quyền qua `/auth/me`, KPI tổng hợp từ API thật (tổng thiệp, tổng khách mời, tổng RSVP, số thiệp sắp hết hạn ≤ 3 ngày / chờ dọn), tìm kiếm theo tên/slug/cặp đôi và lọc 7 trạng thái vòng đời.
2. **Tạo / chỉnh thiệp, hai họ, sự kiện, lưu nháp, preview kỹ thuật & Publish:** Chỉnh sửa `title`, `brideName`, `groomName`, `brideParents`, `groomParents`, `story`, `theme`, thêm/cập nhật sự kiện (nhà trai/nhà gái/chung, ngày giờ, địa điểm, âm lịch, Google Maps), mở modal **Preview kỹ thuật** (`/preview`), **Publish** (`/publish`) kích hoạt hạn 15 ngày (360 giờ) từ lần đầu.
3. **Thời hạn 15 ngày:** Hiển thị `firstPublishedAt`, `expiresAt` (giờ VN + UTC), đếm ngược, `expiryVersion`; gia hạn nhanh (`+7/+15/+30` hoặc tùy chọn) giữ nguyên link cũ; rút ngắn yêu cầu tick xác nhận `confirmShorten=true`; tự khóa mọi nút chỉnh sửa/gia hạn sau khi hết hạn hoặc `[PURGED]`.
4. **Import CSV & Link mời & Chia sẻ thủ công:** Xem trước CSV báo lỗi từng dòng & cảnh báo trùng lặp; cam kết chống lặp bằng `idempotencyKey` (SHA-256 nội dung CSV); hiện link / cấp mới / xoay link / thu hồi; copy lời mời từng khách hoặc hàng loạt (`/deliveries/preview`) và đánh dấu `shared_manually` (`/deliveries/mark-shared`); hiển thị rõ nhãn **"Link kỹ thuật · chưa gửi thật — chưa có web thiệp khách mời"**.
5. **RSVP, Lời chúc & Xuất CSV theo quyền:** Thống kê RSVP theo sự kiện, danh sách RSVP & lời chúc riêng tư, xuất file CSV UTF-8 BOM (`guests`, `rsvps`, `wishes`), xử lý rõ `loading / rỗng / lỗi mạng / 401 / 403 / 409 / 410 / 429`.

---

## 4. Kết Quả Kiểm Thử Tự Động, Trình Duyệt Chrome & Đo Tải 1 / 5 / 10 Thiệp

### A. Build, Unit Test & Hồi Quy Core
- `admin`: `npm run typecheck` **PASS**, `npm test` **PASS (3/3)**, `npm run build` **PASS** (`15.90 kB gzip`).
- `core`: `npm run typecheck` **PASS**, `npm test` **PASS (21/21 suites, 76/76 tests)**.

### B. Kiểm Thử Trình Duyệt Chrome Thực Tế (Desktop 1440×900 & Mobile 390×844)
Chạy qua [`scripts/admin-v1-browser-e2e.mjs`](../scripts/admin-v1-browser-e2e.mjs) trên live `https://wedding-admin-preview.wedding-core.workers.dev`:
- **0 lỗi console, 0 lỗi CSP, 0 uncaught exceptions**, mobile không tràn ngang.
- **`localStorage.length === 0` và `sessionStorage.length === 0`** trước khi đăng nhập, sau khi đăng nhập và sau khi đăng xuất.
- **7 ảnh chụp màn hình thực tế đã lưu trong `docs/screenshots/`:**
  1. `docs/screenshots/01-login-desktop.png` (Đăng nhập Desktop)
  2. `docs/screenshots/02-login-mobile.png` (Đăng nhập Mobile 390×844)
  3. `docs/screenshots/03-dashboard-desktop.png` (Dashboard với 10+ thiệp đang hoạt động)
  4. `docs/screenshots/04-detail-info-desktop.png` (Chi tiết thiệp, hai họ & sự kiện)
  5. `docs/screenshots/05-detail-expiry-desktop.png` (Quản lý thời hạn 15 ngày & gia hạn/rút ngắn)
  6. `docs/screenshots/06-detail-import-desktop.png` (Import CSV, xem trước & chia sẻ thủ công)
  7. `docs/screenshots/07-detail-responses-desktop.png` (RSVP, Lời chúc & Xuất CSV)

### C. Đo Tải Có Giới Hạn Theo Cấp 1 / 5 / 10 Thiệp (Giữ Nguyên Rate Limit)
Chạy bằng [`scripts/admin-v1-load-and-verify.mjs`](../scripts/admin-v1-load-and-verify.mjs) qua CORS origin thật (`https://wedding-admin-preview.wedding-core.workers.dev`), đồng thời xác minh 2 studio cách ly (`403`), import lặp idempotent (`200`, 0 trùng khách), và gia hạn (`expiryVersion 1→2`):

| Cấp đo tải (dữ liệu giả) | Số thiệp hoạt động | Tổng request (hỗn hợp Admin + Public Resolve) | Thành công (2xx) | HTTP 429 | HTTP 5xx | Latency p50 | Latency p95 | Max |
|---|---|---|---|---|---|---|---|---|
| **Cấp 1** | 1 thiệp | 15 | 15 | 0 | 0 | 274 ms | 640 ms | 640 ms |
| **Cấp 2** | 5 thiệp | 30 | 30 | 0 | 0 | 269 ms | 454 ms | 483 ms |
| **Cấp 3** | 10 thiệp | 45 | 45 | 0 | 0 | 270 ms | 424 ms | 439 ms |

- **Chỉ số D1 Remote (`wedding-core-preview-db`, APAC/HKG) sau đo tải:** `13` thiệp tổng (`12` hoạt động, `1` `[PURGED]`), `37` khách giả, dung lượng DB `475,136 bytes` (~`0.45 MB` / 500 MB Free Tier), truy vấn tổng hợp `sql_duration_ms = 0.517 ms`, `rows_read = 55`, `rows_written = 0`.
- **Worker CPU:** đã đo thực tế trên Cron thật `5 ms` (ngưỡng Free Tier `<= 10 ms`); không bỏ rate limit; chưa chạy tải lớn trên production.
