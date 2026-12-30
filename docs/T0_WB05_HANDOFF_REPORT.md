# Báo Cáo Bàn Giao (Vòng 3 — Đóng 2×P1 Cuối) — T0: WB-05 Noir Editorial (V14)

- **Repository duy nhất:** `https://github.com/hoangtunf2/thiep.git` (không push `backup`, không merge `main`)
- **Nhánh:** `feat/templates-t0-wb05`
- **Code Commit SHA:** `d7ddcf0`
- **Live Templates Preview Worker:** `https://wedding-templates-preview.wedding-core.workers.dev` (Version `dd46ed7e-debe-48e5-a675-bf968eee5316`, chỉ gắn `env.ASSETS`, `no-store` cho script điều phối)
- **Live Admin Preview Worker:** `https://wedding-admin-preview.wedding-core.workers.dev` (Version `03cd4eba-5b59-4850-86e9-8ead240bbe24`, bundle `index-CIf4nOtl.js` / `index-FaqXbfwX.css`)
- **Live Core Preview Worker:** `https://wedding-core-preview.wedding-core.workers.dev` (giữ nguyên 100%, 0 thay đổi logic/D1/Cron)
- **Dữ liệu kiểm thử:** 100% dữ liệu giả lập (synthetic), giữ nguyên 3 bản sửa Vòng 1, bố cục & JS riêng V14.

---

## 1. Đã đóng dứt điểm 2 lỗi P1 còn lại từ Nghiệm thu T0 Vòng 2

| Lỗi | Biện pháp khắc phục (`d7ddcf0`) |
|-----|---------------------------------|
| **P1 — Admin vẫn tạo/gắn/phát hành thiệp không có renderer (`ivory/1`)** | 1. Thêm cờ `hasGuestRenderer` và hằng mặc định `DEFAULT_TEMPLATE_ID = "noir-editorial"`, `DEFAULT_TEMPLATE_VERSION = "14.0"` trong `admin/src/template-registry.ts`.<br>2. `emptyCreateForm()` mặc định WB-05 V14 (`noir-editorial` `14.0`).<br>3. `resolveRegisteredTemplateInput` & `validateTemplateLinkAction` chặn mọi mẫu có `hasGuestRenderer: false` (`validateTemplateLinkAction("ivory")` → `{ ok: false }`).<br>4. Tab **Giao diện** phân biệt rõ `WB-05 · Noir Editorial (V14) — Sẵn sàng` và khóa chọn mới các mẫu `ivory`/`minimal`/`floral` (`Chưa hỗ trợ hiển thị khách`).<br>5. Thiệp cũ `ivory/1` giữ nguyên snapshot cũ (không tự đổi ngoài yêu cầu), hiển thị banner cảnh báo và khóa nút **Phát hành** cho tới khi nhân viên chuyển sang WB-05 V14. |
| **P1 — Nút cuộn `#names` & SVG `<use>` bị `<base href>` điều hướng sang preview** | 1. **Xóa hoàn toàn thẻ `<base href>`** khỏi `guest-bootstrap.js` và `guest.html`; thay bằng chuyển trực tiếp `./assets/` sang đường dẫn tuyệt đối `/templates/noir-editorial/14.0/assets/` khi mount CSS và `<img>` (bảo toàn 100% cả internal anchor `#names` lẫn inline SVG `<use href="#photo-icon">`).<br>2. Gắn handler `click` cho `a.scroll-arrow` trong `wb05-live-resolver.js` (`e.preventDefault(); document.getElementById("names")?.scrollIntoView(...)`) giữ nguyên chính xác URL `/i/<token>`.<br>3. Đặt `Cache-Control: no-store` trong `templates/worker.ts` cho các file JS điều phối (`guest-bootstrap.js`, `renderer-registry.js`, `wb05-live-resolver.js`). |

---

## 2. Kết quả kiểm thử hồi quy & Chrome E2E thực tế

- **Admin (`admin/`):** `tsc --noEmit` **0 lỗi**, **20/20 unit tests PASS** (gồm test mới kiểm chứng mặc định WB-05 V14, chặn `ivory`/`minimal`/`floral`, `hasGuestRendererForTemplate`, và `guest-bootstrap.js` không tạo `<base>`), `vite build` **PASS**.
- **Core API:** `tsc --noEmit` **0 lỗi**, **21/21 file, 76/76 tests PASS**.
- **Chrome Headless E2E (`scripts/t0-wb05-e2e.mjs`) trên live Cloudflare Preview:**
  - **Nút `+ Tạo thiệp` mặc định trên Dashboard:** tạo thiệp mặc định `noir-editorial@14.0`.
  - **Thiệp cũ `ivory/1` mở trong Admin:** nút **Phát hành** bị vô hiệu hóa + hiện banner cảnh báo, snapshot cũ không bị sửa.
  - **Mở thiệp khách WB-05 → bấm `MỞ THIỆP` → bấm mũi tên cuộn ↓ (`a.scroll-arrow`):** `window.location.pathname` giữ nguyên `/i/<token>`, `document.querySelector("base") === null`, `#photo-icon` hợp lệ, dữ liệu khách giữ nguyên và `#names` cuộn đúng vào khung nhìn (`top=0px`).
  - **Giữ nguyên toàn bộ kiểm chứng Vòng 1 & 2:** 360/390/430px + 1366×768 không tràn ngang, 0 ảnh demo ở bản khách 0 ảnh, 2 khách/2 sự kiện đúng quyền, gia hạn +7 ngày giữ V14, thu hồi 0 PII, chặn `ivory/1` không mount V14, 0 lỗi console/CSP/exception, `localStorage = 0`, `sessionStorage = 0`.
  - *Ghi chú:* Kiểm thử trên **Safari iPhone thật** vẫn cần Hoàng xác nhận trực tiếp.
