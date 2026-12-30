# Báo Cáo Bàn Giao — E1: Trình Chỉnh Sửa Thiệp Trực Quan (Wedding Admin)

- **Repository duy nhất:** `https://github.com/hoangtunf2/thiep.git` (không push `backup`, không merge `main`)
- **Nhánh:** `feat/admin-visual-editor-e1` (tách từ nền T0 Vòng 3 `d7ddcf0`)
- **Code Commit SHA:** `447fe31`
- **Live Admin Preview:** `https://wedding-admin-preview.wedding-core.workers.dev` (Version `fffb87e0-eb35-4488-8b4e-e987bb201c0f`, bundle `index-DMr5rqCz.js` / `index-CZprGsXt.css`, chỉ gắn `env.ASSETS`, strict CSP `style-src 'self'`)
- **Live Templates Preview:** `https://wedding-templates-preview.wedding-core.workers.dev` (Version `089a4f56-eca7-4e13-b465-58a97bd71885`, chỉ gắn `env.ASSETS`)
- **Live Core Preview:** `https://wedding-core-preview.wedding-core.workers.dev` (Version `8ab18b70-8f1a-4781-ab83-6b911b6cf0e6`, 0 D1 migration, tương thích ngược 100% với thiệp cũ)
- **Phạm vi:** Chỉ hoàn thiện **E1** với dữ liệu giả lập (chưa mở E2, chưa gửi thật, chưa dùng dữ liệu khách thật).

---

## 1. Kiến trúc & tính năng E1 đã hoàn thiện

1. **Schema chỉnh sửa chuẩn hóa & Server-side Validation (`src/security/validation.ts`, `src/domain/weddings/service.ts`, `admin/src/editor-schema.ts`):**
   - Lưu override riêng theo từng thiệp + `(templateId, templateVersion)` trong `theme.visualOverrides` (`schemaVersion: 1`), tự đóng gói vào snapshot bất biến khi phát hành; **0 D1 migration**, không ảnh hưởng thiệp cũ hoặc mẫu gốc.
   - Server kiểm tra chặt danh sách khóa hợp lệ (`textSlots`: `hero.groom`, `hero.bride`, `hero.save`, `names.headline`, `names.story`, `dress.copy`, `footer.copy`; `imageSlots`: `hero`, `arch`, `gallery-1..4`), font allowlist (`condensed`, `serif`, `sans` đều đủ dấu tiếng Việt), giới hạn cỡ chữ `0.75–1.35`, màu hex `#RRGGBB`, dịch tương đối `-24..+24px`, zoom `1.0–2.0×`, điểm nhìn `0–100%`, chỉ nhận URL ảnh `https://` hoặc rỗng, và sanitize văn bản thuần trước khi phát hành (chặn raw HTML/CSS/JS).
   - **Một nguồn duy nhất cho tên cặp đôi & câu chuyện:** Sửa `hero.groom` / `hero.bride` / `names.story` cập nhật thẳng `editDraft.groomName` / `brideName` / `story`, đồng bộ toàn bộ vị trí trên thiệp.
   - **Quy tắc ảnh theo slot ID rõ ràng:** Không có slot `venue` (địa điểm để trống vì chưa có mapping theo sự kiện), không đoán từ thứ tự album/alt, không hiển thị ảnh demo trên bản khách.
2. **Trình chỉnh sửa 3 cột trên Desktop Admin (`admin/src/editor-view.ts`, `admin/src/main.ts`, `admin/src/styles.css`):**
   - **Cột trái:** Danh sách khối & vùng sửa (`Chữ`/`Ảnh`), nút **Hoàn tác / Làm lại** (`EditorUndoStack` 30 bước, tự xóa khi đổi thiệp/đăng xuất), nút **Khôi phục mặc định mẫu**.
   - **Cột giữa:** Preview khổ điện thoại authenticated (**không mở iframe khách, không hạ CSP**), chuyển nhanh **`360px` / `390px` / `430px`**, bấm trực tiếp vào chữ hoặc ảnh để chọn vùng sửa.
   - **Cột phải:** Inspector thuộc tính vùng đang chọn — chữ (nội dung, font, cỡ chữ, màu swatches, căn lề, dịch X/Y, khôi phục vùng) và ảnh (chọn từ kho ảnh riêng của thiệp, thêm ảnh `https://` mới qua `POST /media`, crop/zoom không méo `object-fit: cover`, điểm nhìn X/Y, xóa ảnh khỏi khung).
   - Toàn bộ cảnh báo chưa lưu (`hasUnsavedChanges`), khóa form và bảo vệ `Lưu nháp → Phát hành` hoạt động đồng bộ.
3. **Hiển thị thực tế trên WB-05 V14 (`templates/public/templates/noir-editorial/14.0/wb05-live-resolver.js`):**
   - Áp dụng `visualOverrides` đã xác thực cho đúng `noir-editorial@14.0` (chữ, màu, font, căn lề, dịch vị trí, và `imageSlots` với crop/zoom), giữ nguyên hiệu ứng mở cánh, carousel và quy tắc 0 ảnh demo.

---

## 2. Kết quả kiểm thử & Hạn chế ghi nhận

- **Core API:** `tsc --noEmit` **0 lỗi**, **22/22 file, 77/77 tests PASS** (gồm `tests/integration/e1-visual-overrides.test.ts` kiểm chứng cô lập A/B, snapshot bất biến khi sửa nháp, từ chối override sai schema HTTP 400, sanitize XSS).
- **Admin:** `tsc --noEmit` **0 lỗi**, **21/21 unit tests PASS** (gồm test `EditorUndoStack`, schema WB-05, `planWb05WeddingImages` với explicit `imageSlots` + crop/zoom + xóa ảnh hero), `vite build` **PASS**.
- **Chrome Headless E2E (`scripts/e1-visual-editor-e2e.mjs`) trên live Cloudflare Preview:**
  - Desktop `1440×900` (bố cục 3 cột, chuyển `360/390/430px`, bấm trực tiếp `hero.groom`, đổi màu `#9F1239`, đổi font `serif`, Undo/Redo, Lưu nháp, Phát hành, xác nhận Wedding B không bị ảnh hưởng).
  - Mobile `360/390/430px` trên link khách live: áp dụng đúng màu `#9F1239`, font `serif`, tên tiếng Việt dài (`Nguyễn Hoàng Minh Nhật` & `Trần Lê Phương Thảo`) không tràn ngang, 0 ảnh demo, 0 lỗi console/CSP/exception, `localStorage = 0`, `sessionStorage = 0`.
- **Ảnh chụp kiểm chứng (`docs/screenshots/e1/`):** `01-editor-desktop-1440.png`, `02-wb05-with-overrides-390.png`.
- **Hạn chế hiện tại (đúng phạm vi E1):**
  - Kho ảnh trong E1 hiện dùng URL ảnh `https://` qua API `/media` hiện có (chưa tích hợp upload binary trực tiếp lên R2/storage; ảnh địa điểm theo từng sự kiện vẫn để trống cho tới khi mở rộng mapping sự kiện).
  - Kiểm thử trên **Safari iPhone thật** vẫn cần chủ studio xác nhận trực tiếp trên máy iPhone.
