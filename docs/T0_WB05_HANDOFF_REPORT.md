# Báo Cáo Bàn Giao — T0: Tích Hợp Mẫu WB-05 Noir Editorial (V14) Vào Wedding Admin

- **Repository duy nhất:** `https://github.com/hoangtunf2/thiep.git` (không push `backup`, không merge `main`)
- **Nhánh:** `feat/templates-t0-wb05` (tách từ nền Admin R3 đã duyệt)
- **Code Commit SHA:** `33f0d73`
- **Source Pin WB-05 V14:** `bc033b7f2a994cdc905132057827e8f700ccefe8` (`SOURCE-MANIFEST.json` giữ nguyên)
- **Live Templates Preview Worker:** `https://wedding-templates-preview.wedding-core.workers.dev` (Version `e79b7e93-3d1b-4e30-804a-8be55945e4a2`, chỉ gắn `env.ASSETS`, 0 D1, 0 secrets)
  - URL preview mẫu đã đăng ký: `https://wedding-templates-preview.wedding-core.workers.dev/templates/noir-editorial/14.0/`
- **Live Admin Preview Worker:** `https://wedding-admin-preview.wedding-core.workers.dev` (Version `b963da24-5564-42cb-8a80-8ff8ddb7add6`, chỉ gắn `env.ASSETS`, bundle `index-CaFAcIUF.js` / `index-FaqXbfwX.css`)
- **Live Core Preview Worker:** `https://wedding-core-preview.wedding-core.workers.dev` (chỉ cập nhật `PUBLIC_INVITE_ORIGIN` & `CORS_ALLOWED_ORIGINS` trên `env.preview` của `wrangler.jsonc`; 0 thay đổi logic Core, D1 hay Cron)
- **Dữ liệu kiểm thử:** 100% dữ liệu giả lập (synthetic), chưa gửi SMS/Messenger thật. Lưu ý: bộ ảnh trong `assets/wb05-reference/` là ảnh mẫu tham chiếu/tái dựng minh họa, cần thay bằng ảnh thật được khách cho phép trước khi dùng thương mại.

---

## 1. Hạng mục đã hoàn thiện theo yêu cầu T0

1. **Đăng ký mẫu `noir-editorial` phiên bản `14.0` (WB-05) trong Template Registry (`admin/src/template-registry.ts`):**
   - Chỉ chấp nhận alias đã đăng ký (`WB-05`, `noir-editorial`, `noir-editorial@14.0`) hoặc URL preview chính thức trên `https://wedding-templates-preview.wedding-core.workers.dev/templates/noir-editorial/14.0/`.
   - Chặn tuyệt đối URL website tùy ý bên ngoài, `http://`, `javascript:`, hoặc path chưa đăng ký (**0 fetch calls**). Không lưu path review riêng khó đoán vào repo/catalog/public DTO.
   - Cố định phiên bản bất biến `(templateId, templateVersion)` trên snapshot phát hành: xóa alias preview hoặc đăng ký thêm phiên bản mới (V15) không làm đổi các link V14 đã phát hành.
2. **Tích hợp nguyên bản WB-05 Noir Editorial V14 (`templates/public/templates/noir-editorial/14.0/`):**
   - Giữ nguyên 100% font nhúng OFL (Barlow Condensed + Cormorant Garamond), CSS inline, hiệu ứng mở cánh, chồng tên nửa chữ lên ảnh, lớp hoa một bên với alpha mask, sóng SVG, carousel ngang, cùng đúng hai file `motion-v13.js` và `album-carousel-v7.js`.
   - Bỏ hoàn toàn RSVP/wishes theo yêu cầu riêng của WB-05; không thêm thanh demo hay nhãn kỹ thuật.
   - Kết nối trực tiếp Core Public API v1 (`POST /api/v1/public/invitation/resolve` chỉ đọc, và `POST /api/v1/public/invitation/open` chỉ gửi khi khách thực sự bấm **`MỞ THIỆP`**) qua `wb05-live-resolver.js` dùng `textContent` thuần (chống XSS).
   - **Quy tắc ảnh địa điểm:** Không đoán ảnh địa điểm từ thứ tự hoặc `alt` của `wedding.images[]`; ẩn gọn khối ảnh địa điểm trên link khách thực tế (vì `wedding.images[]` V1 là mảng phẳng dùng chung đám cưới), chỉ dùng `wedding.images[]` cho các vị trí dùng chung toàn thiệp.
   - Nút **Chỉ đường** mở Google Maps (`https://www.google.com/maps/dir/?api=1&destination=...`, xác thực hostname Google Maps chính thức, không nhúng bản đồ, không API key).
   - Màn hình lỗi (404 / 410 hết hạn / thu hồi / lỗi mạng) hiển thị giao diện Noir Editorial gọn gàng, **0 rò rỉ PII và 0 tên mẫu mặc định**.
3. **Mục "Liên kết mẫu thiệp" trong Wedding Admin (`admin/src/main.ts`):**
   - Dán URL WB-05 đã đăng ký (hoặc bấm `Dùng link mẫu WB-05 (V14)`) → bấm **Nhận diện mẫu** → chọn **Tạo thiệp mới với mẫu này** hoặc **Gắn vào thiệp đang chỉnh sửa**.
   - Tab **Giao diện** trong chi tiết thiệp bổ sung lựa chọn `WB-05 · Noir Editorial (V14)` và lưu đúng `templateVersion: "14.0"`.

---

## 2. Kết quả kiểm thử tự động & Chrome E2E thực tế

- **Admin (`admin/`):** `tsc --noEmit` **0 lỗi**, **16/16 unit tests PASS** (gồm test allowlist, chặn URL tùy ý, xóa alias không hỏng V14, thêm V15 không đổi V14), `vite build` **PASS**.
- **Core API:** `tsc --noEmit` **0 lỗi**, **21/21 file, 76/76 tests PASS**.
- **Chrome Headless E2E (`scripts/t0-wb05-e2e.mjs`) trên live Cloudflare Preview:**
  - **Admin Desktop `1366×768`:** Chặn URL `https://evil.example/fake-template`, nhận diện chính xác URL WB-05 V14.
  - **Mobile `360px`, `390px`, `430px`:** `overflow = false`, 0 lỗi console/CSP/exception, `localStorage = 0`, `sessionStorage = 0`.
  - **2 khách / 2 sự kiện:**
    - Khách 1 (`Anh Minh Quân`, chỉ mời *Lễ Vu Quy*): chỉ hiển thị *Lễ Vu Quy*, **không lộ** *Tiệc Cưới Tối*, 1 nút Chỉ đường Google Maps, không có form RSVP/wishes, không đoán ảnh địa điểm.
    - Khách 2 (`Chị Thảo Vy`, mời cả 2 buổi): hiển thị đủ cả *Lễ Vu Quy* và *Tiệc Cưới Tối* với 2 nút Chỉ đường Google Maps.
  - **Gia hạn +7 ngày:** Link Khách 2 vẫn hoạt động và giữ nguyên phiên bản `14.0`.
  - **Thu hồi link Khách 1:** Hiển thị màn hình *"Thiệp mời không còn khả dụng"* an toàn, 0 PII, 0 tên mẫu mặc định.
  - *Ghi chú:* Kiểm thử thực tế trên **Safari iPhone thật** cần Hoàng mở trực tiếp link preview trên máy iPhone để duyệt cảm nhận chuyển động/font thực tế.

---

## 3. Ảnh chụp kiểm chứng (`docs/screenshots/t0/`)
- `01-admin-template-link-desktop.png` (Admin `Liên kết mẫu thiệp` 1366×768)
- `02-wb05-cover-390.png` (Màn mở thiệp WB-05 cá nhân hóa `Anh Minh Quân` 390×844)
- `03-wb05-guest1-390.png` (WB-05 mở hoàn tất — chồng tên nửa chữ, marquee, dữ liệu từ Core API 390×844)
- `04-wb05-guest2-two-events-390.png` (Khách 2 mời đủ 2 sự kiện 390×844)
- `05-wb05-revoked-safe-390.png` (Màn hình link thu hồi/hết hạn an toàn 0 PII 390×844)
