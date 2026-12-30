# Báo Cáo Bàn Giao (Vòng 2 — Đóng P0 & 2×P1) — T0: Tích Hợp WB-05 Noir Editorial (V14)

- **Repository duy nhất:** `https://github.com/hoangtunf2/thiep.git` (không push `backup`, không merge `main`)
- **Nhánh:** `feat/templates-t0-wb05`
- **Code Commit SHA:** `917c290`
- **Source Pin WB-05 V14:** `bc033b7f2a994cdc905132057827e8f700ccefe8`
- **Live Templates Preview Worker:** `https://wedding-templates-preview.wedding-core.workers.dev` (Version `6b769da7-3920-47b3-9289-4cbaf33922bf`, chỉ gắn `env.ASSETS`, 0 D1, 0 secrets)
- **Live Admin Preview Worker:** `https://wedding-admin-preview.wedding-core.workers.dev` (Version `f4c755d7-a085-4eeb-b0b4-bf130789a374`, chỉ gắn `env.ASSETS`, bundle `index-D7BtINU9.js` / `index-FaqXbfwX.css`)
- **Live Core Preview Worker:** `https://wedding-core-preview.wedding-core.workers.dev` (giữ nguyên 100%, 0 thay đổi logic/D1/Cron)
- **Dữ liệu kiểm thử:** 100% dữ liệu giả lập (synthetic), chưa gửi thật, không đổi thẩm mỹ V14 hay giao diện Admin hiện tại.

---

## 1. Đã đóng dứt điểm cả 3 lỗi từ Nghiệm thu T0 Vòng 1

| Mức độ | Lỗi Dot chỉ ra | Biện pháp khắc phục (`917c290`) |
|--------|----------------|---------------------------------|
| **P0** | `/i/<token>` luôn trả `guest.html` V14; `noir-editorial/15.0` hoặc `ivory/1` vẫn hiện UI/JS V14. | Chuyển `/i/<token>` trong `templates/worker.ts` sang phục vụ trang bootstrap trung tính `/guest-bootstrap.html` + `/renderer-registry.js` + `/guest-bootstrap.js`. Chỉ nạp HTML/CSS/JS của V14 khi `(dto.wedding.template.id, dto.wedding.template.version)` khớp chính xác `noir-editorial@14.0` trong `WeddingTemplateRendererRegistry`. Mọi mẫu/phiên bản chưa có renderer (`ivory/1`, `noir-editorial/15.0`) bị chặn ngay với màn hình *"Mẫu thiệp chưa được hỗ trợ"* mà **không tải UI/JS V14**. |
| **P1** | Ảnh khách bị thay bằng ảnh demo (`guest.html` giữ `src` ảnh minh họa; 0 hoặc 1 ảnh vẫn hiện ảnh demo ở vòm). | Xóa sạch toàn bộ `src`/`srcset` ảnh demo cặp đôi/địa điểm/trang phục/album khỏi `guest.html` (ảnh demo chỉ còn ở trang xem mẫu tĩnh `index.html`). Trong `planWb05WeddingImages` (`wb05-live-resolver.js`): 0 ảnh → hero dùng placeholder biên tập trung tính, ẩn vòm & album; 1 ảnh → gắn vào hero, ẩn vòm & album (không lộ ảnh demo ở vòm); ≥ 2 ảnh → gắn đúng `images[0]` (hero), `images[1]` (vòm), và toàn bộ `images[]` (album). Tuyệt đối không đoán ảnh địa điểm hay trang phục. |
| **P1** | Nhận WB-05 rồi sửa ô URL thành URL không hợp lệ nhưng chưa bấm Nhận diện: nút Tạo/Gắn vẫn chọn WB-05 cũ. | Khi sự kiện `input` trên `#tpl-link-input` thay đổi: lập tức xóa `state.resolvedTemplate = null` và vô hiệu hóa ngay cả 2 nút Tạo/Gắn. Đồng thời tại lúc click Tạo hoặc Gắn, gọi `validateTemplateLinkAction(liveInput)` xác thực lại trực tiếp giá trị hiện tại của ô URL (**0 API call** nếu không hợp lệ). |

---

## 2. Kết quả kiểm thử tự động & Chrome E2E thực tế

- **Admin (`admin/`):** `tsc --noEmit` **0 lỗi**, **19/19 unit tests PASS** (16 test cũ + 3 suite hồi quy mới cho P0 renderer registry `ivory/1` / `noir-editorial/15.0` / pin V14 khi thêm V15, P1 kiểm tra `guest.html` + 0/1/3 ảnh, và P1 sửa URL rồi click ngay + đổi alias hợp lệ gắn đúng thiệp), `vite build` **PASS**.
- **Core API:** `tsc --noEmit` **0 lỗi**, **21/21 file, 76/76 tests PASS**.
- **Chrome Headless E2E (`scripts/t0-wb05-e2e.mjs`) trên live Cloudflare Preview:**
  - **Admin Desktop `1366×768`:** Chặn URL lạ, nhận diện WB-05 V14, và xác minh sửa ô URL lập tức khóa cả 2 nút Tạo/Gắn.
  - **Mobile `360/390/430px` (0 ảnh upload):** 0 ảnh demo cặp đôi/trang phục/địa điểm, placeholder hero trung tính, ẩn vòm/album, 2 khách / 2 sự kiện đúng quyền, gia hạn +7 ngày giữ nguyên V14, thu hồi link 0 PII.
  - **Chặn mẫu chưa hỗ trợ trên live preview:** Tạo thiệp `ivory/1` thật trên Core preview → mở `/i/<token>` xác nhận hiện *"Mẫu thiệp chưa được hỗ trợ"* và **không mount `main.sheet` của V14**.
  - **0 lỗi console, 0 lỗi CSP, 0 exception, `localStorage = 0`, `sessionStorage = 0`**.
  - *Ghi chú:* Kiểm thử trên **Safari iPhone thật** vẫn cần Hoàng mở trực tiếp link preview trên máy iPhone để duyệt trước khi chốt dùng dữ liệu thật.

---

## 3. Ảnh chụp kiểm chứng (`docs/screenshots/t0/`)
- `01-admin-template-link-desktop.png`
- `02-wb05-cover-390.png`
- `03-wb05-guest1-390.png` (placeholder trung tính 0 ảnh demo)
- `04-wb05-guest2-two-events-390.png`
- `05-wb05-revoked-safe-390.png`
