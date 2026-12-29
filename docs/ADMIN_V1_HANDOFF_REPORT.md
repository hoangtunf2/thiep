# Báo Cáo Nghiệm Thu Wedding Admin V1 — Vòng 2 (Khắc Phục Review R1 Của Dot)

- **Ngày bàn giao:** 29/12/2026
- **Repository chính duy nhất:** `https://github.com/hoangtunf2/thiep.git` (repo cũ `Hoang1632/thi-p` khóa push)
- **Nhánh:** `feat/admin-v1` (Core C5 giữ nguyên hoàn toàn — không sửa backend, không đổi CORS, không đổi 15 ngày, không đổi Cron, chưa merge `main`, chưa bật gửi thật, chưa mua dịch vụ)
- **Commit sửa lỗi vòng 2 (mã nguồn, test & ảnh):** `0f875f2c3f9a302f6d3637e44fe89b51b0093277` (`0f875f2`)
- **Link Web Admin Preview:** `https://wedding-admin-preview.wedding-core.workers.dev` (Worker static `wedding-admin-preview`, Version `ebd91ef7-e8dc-4145-9aa0-d5e3f8e4bd7d`, chỉ có `env.ASSETS`, `run_worker_first: true`)
- **Link Core API Preview:** `https://wedding-core-preview.wedding-core.workers.dev`

---

## 1. Bảng Đối Chiếu Khắc Phục Từng Lỗi Review Vòng 1 Của Dot

| Hạng mục Dot R1 | Nguyên nhân gốc | Cách khắc phục (chỉ frontend `admin/`) | Kiểm chứng thực tế | Trạng thái |
|---|---|---|---|---|
| **P0-1: Nút tạo thiệp gọi `render()` trước khi đọc input làm mất dữ liệu** | `create-wedding-form` đặt `state.createLoading = true; render()` trước khi đọc `cw-title/slug/bride/groom`. | Quản lý form qua `state.createForm`, **chụp toàn bộ payload trước `render()`**, giữ nguyên dữ liệu đã nhập khi API báo lỗi và khóa submit lặp (`if (state.createLoading) return`). | Chrome E2E thật tạo thiệp `ui-create-77f0c1` qua modal UI (tiêu đề, slug, cô dâu, chú rể, hai họ) thành công & mở thẳng trang chi tiết. | **PASS** |
| **P0-2: CSV / idempotency / strategy / page & trạng thái tab rò rỉ khi đổi thiệp A → B** | `openWeddingDetail()` không reset đủ state theo `weddingId`, và `csvPreview`/`csvCommit` không ràng buộc `(weddingId, csvText, strategy)`. | Thêm `resetWeddingScopedState()` khi đổi thiệp (xóa sạch `csvText`, `csvIdempotencyKey`, `csvDuplicateStrategy`, `csvPreview`, `csvCommit`, `guestsPage/rsvpsPage/wishesPage`, `deliveryPreviews/Jobs`). Ràng buộc `buildCsvPreviewBindingKey(weddingId, csvText, strategy)` — mọi sửa đổi CSV hoặc đổi chiến lược đều vô hiệu preview và khóa nút Commit cho tới khi xem trước lại. | Unit test + Chrome E2E: đổi A → B xóa trắng textarea CSV, sửa CSV khóa ngay nút Commit bắt xem trước lại. | **PASS** |
| **P0-3: Không chặn response đến muộn (race A ↔ B, stale 401 xóa phiên mới, logout lỗi mạng)** | Thiếu `sessionGeneration`, `requestGeneration` và `AbortController`; `logout()` chờ API trước khi xóa token. | Thêm `sessionGeneration` đơn điệu trong `InMemorySessionStore` (`admin/src/api.ts`) + `AbortController` & `detailReqGen/tabReqGen/dashboardReqGen` trong `admin/src/main.ts`. `notifyUnauthorized(reqGen)` bỏ qua `401` cũ nếu `reqGen !== currentGen`. `logout()` xóa token & hủy mọi request in-flight **ngay lập tức** trước khi gọi `POST /logout` (vẫn sạch state dù mạng lỗi). | Unit test: `401` cũ từ phiên #1 không xóa phiên #2; `logout()` khi offline vẫn xóa sạch `sessionStore` và tăng generation. | **PASS** |
| **P1: KPI giới hạn 15 thiệp & tính lỗi = 0; chia sẻ hàng loạt giới hạn 50 khách; nút chỉ đường Google Maps** | KPI chỉ cắt 15 thiệp và `catch => {g:0, r:0}`; chia sẻ hàng loạt chỉ lấy trang 1 (≤50); thiếu nút chỉ đường. | `aggregateDashboardMetrics` (`admin/src/app-helpers.ts`) tổng hợp đủ mọi thiệp chưa purge theo từng lô 5, hiển thị phạm vi thật (`X/Y thiệp`) và nếu lỗi tải bất kỳ thiệp nào sẽ báo `"Không xác định"` (không cộng `0` giả). `listAllActiveInviteIds()` + `previewDeliveries()` duyệt đủ mọi trang khách mời và chia lô 50 (`51+` khách không bị cắt). Thêm nút **"Chỉ đường (Google Maps)"** (`buildGoogleMapsUrl`, mở URL ngoài `target="_blank" rel="noopener noreferrer"`, không nhúng bản đồ/API key). | Unit test **16 thiệp** (cả thành công & 1 thiệp lỗi → `status="error"`, `totalGuests=null`), test **55 khách** (2 trang → 55 preview theo lô `50+5`), test Google Maps URL & Chrome E2E. | **PASS** |
| **Mục 3: Màn Quản lý tài khoản cho `studio_admin` & Tài khoản riêng cho Hoàng** | Chưa có UI tạo tài khoản studio; chưa có tài khoản thử riêng cho Hoàng. | Thêm màn **Quản lý tài khoản** (chỉ hiện với `studio_admin`), gọi `POST /api/v1/admin/auth/users` sẵn có, mặc định quyền tối thiểu `couple_viewer`, bắt buộc tick xác nhận trước khi tạo, không tự đăng ký công khai, không mở lại bootstrap. Tạo tài khoản thử riêng cho Hoàng (`hoang-preview@example.invalid`) lưu cục bộ duy nhất trong `.env.preview.local` (đã gitignore). | Chrome E2E xác minh màn Quản lý tài khoản (`08-admin-users-desktop.png`), đăng xuất & đăng nhập thành công bằng tài khoản Hoàng (`0` lỗi console, `localStorage=0`). | **PASS** |

---

## 2. Cách Đăng Nhập Tài Khoản Thử Nghiệm An Toàn Cho Hoàng

- Mở: `https://wedding-admin-preview.wedding-core.workers.dev`
- Lấy thông tin đăng nhập cục bộ từ file đã gitignore **`.env.preview.local`** trên máy Hoàng (các khóa `PREVIEW_HOANG_EMAIL` / `PREVIEW_HOANG_PASSWORD`, ngoài ra vẫn có `PREVIEW_ADMIN_A_*` và `PREVIEW_ADMIN_B_*` để test cách ly 2 studio).
- **Không commit `.env.preview.local` lên GitHub và không gửi mật khẩu/token vào chat/log.** Bearer token chỉ nằm trong RAM trình duyệt; đóng tab hoặc tải lại trang sẽ tự xóa phiên.

---

## 3. Kết Quả Kiểm Thử Tuần Tự & Đo Tải Tăng Concurrency Có Kiểm Soát

### A. Unit Test, Typecheck, Build & Hồi Quy Core
- `admin/`: `npm run typecheck` **PASS**, `npm test` **PASS (6/6)**, `npm run build` **PASS** (`19.64 kB gzip`).
- `core`: `npm run typecheck` **PASS**, `npm test` **PASS (21/21 suites, 76/76 tests)**.

### B. Chrome Headless E2E (8 Ảnh Màn Hình Tại `docs/screenshots/`)
- `01-login-desktop.png`, `02-login-mobile.png`, `03-dashboard-desktop.png`, `04-detail-info-desktop.png`, `05-detail-expiry-desktop.png`, `06-detail-import-desktop.png`, `07-detail-responses-desktop.png`, **`08-admin-users-desktop.png`** (mới).
- **0 lỗi console, 0 lỗi CSP, 0 exception, `localStorage=0`, `sessionStorage=0`**.

### C. Đo Tải Tăng Concurrency Có Kiểm Soát Trên 10 Thiệp Hoạt Động (`scripts/admin-v1-concurrency-load.mjs`)
Giữ nguyên rate limit, chạy 30 request/mức trên 10 thiệp đang hoạt động qua CORS origin thật (báo cáo trung thực: đây là bài đo concurrency tăng có kiểm soát `c=3/5/10` trong giới hạn Free Tier, chưa phải stress test production tải lớn):

| Số thiệp hoạt động | Concurrency | Tổng Request | 2xx | HTTP 429 | HTTP 5xx | Latency p50 | Latency p95 | Max |
|---|---|---|---|---|---|---|---|---|
| 10 thiệp | **3** | 30 | 30 | 0 | 0 | 312 ms | 598 ms | 756 ms |
| 10 thiệp | **5** | 30 | 30 | 0 | 0 | 324 ms | 437 ms | 473 ms |
| 10 thiệp | **10** | 30 | 30 | 0 | 0 | 311 ms | 545 ms | 629 ms |
