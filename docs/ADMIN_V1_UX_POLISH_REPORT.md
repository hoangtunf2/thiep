# Báo Cáo Bàn Giao — Wedding Admin V1 UX Polish (Cho Dot Nghiệm Thu)

- **Repository duy nhất:** `https://github.com/hoangtunf2/thiep.git` (không push repo cũ `backup`)
- **Nhánh:** `feat/admin-v1-ux-polish` (tách từ `feat/admin-v1` @ `0793d2b`, không merge `main`)
- **Code Commit SHA:** `4be2f9b`
- **Live Admin Preview:** `https://wedding-admin-preview.wedding-core.workers.dev` (Worker Version `b1d97d16-1d59-459b-bb94-d0c667540f34`, chỉ gắn `env.ASSETS`, 0 D1, 0 secrets)
- **Live Core API Preview:** `https://wedding-core-preview.wedding-core.workers.dev` (giữ nguyên 100%, 0 thay đổi backend / Cron / D1)
- **Dữ liệu kiểm thử:** 100% dữ liệu giả lập (synthetic), chưa bật gửi SMS/Messenger thật.

---

## 1. Tóm tắt 6 hạng mục cải tiến UI/UX theo góp ý của Dot

| # | Khu vực | Trước (Before) | Sau (After — `4be2f9b`) |
|---|---------|----------------|-------------------------|
| 1 | **Đăng nhập** | Hiện API Endpoint, giải thích Bearer/RAM/localStorage ngay giữa màn hình; không có nút hiện/ẩn mật khẩu. | Form gọn cho nhân viên studio: Email, Mật khẩu có nút **Hiện/Ẩn**, nút **Đăng nhập** full-width, nhãn *"Môi trường thử nghiệm — chưa gửi thật"*; thông tin kỹ thuật gom vào `<details>Thông tin kỹ thuật (nâng cao)</details>`. |
| 2 | **Điều hướng & Tổng quan** | Thanh tìm kiếm/lọc tách dòng; bảng hiện `slug` và chữ tiếng Anh `owner`. | Sidebar rõ 3 mục (`Tổng quan`, `Thiệp cưới`, `Tạo tài khoản` cho quản trị viên + nút `+ Tạo thiệp`); 4 thẻ KPI tiếng Việt; tìm kiếm + lọc trạng thái gọn 1 hàng trên Desktop `1366×768`; bảng ẩn `slug` & đổi nhãn vai trò sang tiếng Việt (`Quản trị viên`, `Biên tập viên`, `Chỉ xem`). |
| 3 | **Chi tiết thiệp (6 tab)** | Nhiều thuật ngữ kỹ thuật (`Template ID`, `PATCH`, `Publish`, `RSVP`); thiếu nhắc khi có sửa đổi chưa lưu. | Thanh thao tác thống nhất trên đầu (`Lưu nháp`, `Xem trước`, `Phát hành`) + nhãn cảnh báo **`Có thay đổi chưa lưu`** + xác nhận trước khi rời trang (`confirmLeaveIfUnsaved` & `beforeunload`). 6 tab thân thiện: **Thông tin cặp đôi**, **Lịch cưới & địa điểm**, **Giao diện**, **Khách mời**, **Thời hạn thiệp**, **Phản hồi**. |
| 4 | **Nhập khách & Chia sẻ** | Hiện thẳng ô dán CSV thô, `idempotencyKey`, chiến lược trùng lặp gây rối nhân viên không chuyên. | Quy trình **3 bước rõ ràng** (*Bước 1: Tải danh sách → Bước 2: Kiểm tra danh sách → Bước 3: Xác nhận tạo link*), nút **Tải file CSV mẫu**, form thêm tay 1 khách gọn; các tùy chọn kỹ thuật (ô dán CSV, `idempotencyKey`, chiến lược xử lý trùng) ẩn vào `<details>Tùy chọn nâng cao</details>`. Giữ nguyên 100% cơ chế chống rò rỉ A→B (`csvOpGen`, `readCsvFileGuarded`, `executeCsvCommitGuarded`). |
| 5 | **Thời hạn thiệp** | Phải nhập chuỗi UTC ISO thủ công; thiếu so sánh trực quan mốc cũ → mới. | Chọn ngày giờ trực tiếp bằng `<input type="datetime-local">` theo **Giờ Việt Nam (UTC+7)** (`isoToVnDatetimeLocal` / `vnDatetimeLocalToIso`), hiển thị hộp so sánh **`Mốc cũ → Mốc mới`** trực quan, giữ xác nhận rút ngắn hạn; thông số UTC & `expiryVersion` chuyển vào `<details>`. |
| 6 | **Phản hồi & Tài khoản** | Dùng thuật ngữ `RSVP`, nhiều nút xuất tách rời; trang tài khoản có thể gây hiểu nhầm có danh sách/đổi mật khẩu. | Đổi toàn bộ sang **`Xác nhận tham dự`** với 4 thẻ thống kê + 4 sub-tab (`Tham dự`, `Không tham dự`, `Chưa chắc`, `Lời chúc`) + 1 dropdown chọn loại & nút **`Xuất danh sách`** duy nhất. Màn hình tài khoản đổi tên trung thực thành **`Tạo tài khoản`** (ghi rõ phạm vi hiện tại, không tạo nút giả). |

---

## 2. Kết quả kiểm thử tự động & Responsive thực tế trên Chrome

### 2.1. Kiểm thử mã nguồn (Unit + Integration + Build)
- **Admin (`admin/`):**
  - `npm run typecheck` (`tsc --noEmit`): **0 lỗi**
  - `npm test` (`vitest run`): **11/11 test PASS** (giữ nguyên toàn bộ 10 test cũ R1/R2/R3 + bổ sung test chuyển đổi giờ Việt Nam UTC+7 và nhãn vai trò tiếng Việt).
  - `npm run build` (`vite build`): **PASS** (`index-CRNzPtQ2.css` 17.12 kB, `index-CrhGqklu.js` 100.79 kB).
- **Core API (gốc repo):**
  - `npm run typecheck`: **0 lỗi**
  - `npm test`: **21/21 file, 76/76 test PASS** (0 thay đổi backend).

### 2.2. Kiểm thử Chrome Headless E2E trên `wedding-admin-preview` (`scripts/admin-v1-browser-e2e.mjs`)
- **Viewport kiểm tra:** Desktop **`1366×768`** và Mobile **`390×844`**.
- **Typography & Touch Target:** `body font-size = 15px` (đạt chuẩn `14–16px`), toàn bộ nút hiển thị có chiều cao tối thiểu **`44px`** (`minBtnHeight = 44px`), **0 tràn ngang (`overflow = false`)** trên tất cả màn hình.
- **Bảo mật & CSP:** Strict `style-src 'self'; script-src 'self'` (đã loại bỏ inline `style="..."` gây xung đột CSP), **0 lỗi console**, **0 exception**, **`localStorage.length = 0`**, **`sessionStorage.length = 0`**.
- **Luồng E2E đã xác minh:**
  1. Đăng nhập + bật/tắt ẩn hiện mật khẩu + ẩn thông tin kỹ thuật nâng cao.
  2. Tổng quan: thanh tìm kiếm + lọc 1 hàng trên Desktop `1366×768`, không hiện chữ `owner`, mobile `390×844` gọn gàng.
  3. Tạo thiệp mới → sửa lời ngỏ kích hoạt nhãn `Có thay đổi chưa lưu` → bấm `Lưu nháp` trên header thống nhất.
  4. Tab `Lịch cưới & địa điểm`: kiểm tra link chỉ đường Google Maps chuẩn (`https://www.google.com/maps/dir/?api=1&destination=...`, không embed/không API key) trên cả Desktop & Mobile.
  5. Tab `Khách mời`: quy trình 3 bước CSV (dùng 3 khách mẫu → kiểm tra danh sách → mở khóa nút xác nhận → sửa CSV tự khóa lại) + đổi thiệp A → B reset sạch dữ liệu CSV.
  6. Tab `Thời hạn thiệp`: kiểm tra bộ chọn `datetime-local` giờ VN + khung so sánh mốc cũ → mới.
  7. Tab `Phản hồi`: xác minh tiêu đề `Xác nhận tham dự`, 4 sub-tab, dropdown + 1 nút `Xuất danh sách`.
  8. Màn hình `Tạo tài khoản`: mặc định quyền thấp nhất `couple_viewer` + khóa nút tạo cho đến khi tích xác nhận.
  9. Đăng xuất sạch & đăng nhập/đăng xuất lại bằng tài khoản thử nghiệm `Hoàng Studio (Preview)`.

---

## 3. Ảnh chụp đối chiếu Trước / Sau (Before / After)

- **Ảnh Trước (Before):** `docs/screenshots/before/` (`01-login-desktop.png`, `02-login-mobile.png`, `03-dashboard-desktop.png`, `04-detail-info-desktop.png`, `05-detail-expiry-desktop.png`, `06-detail-import-desktop.png`, `07-detail-responses-desktop.png`, `08-admin-users-desktop.png`).
- **Ảnh Sau (After):** `docs/screenshots/after/` (`01-login-desktop.png`, `02-login-mobile.png`, `03-dashboard-desktop.png`, `04-detail-couple-desktop.png`, `05-detail-expiry-desktop.png`, `06-detail-guests-desktop.png`, `07-detail-responses-desktop.png`, `08-admin-users-desktop.png`, `09-dashboard-mobile.png`).
