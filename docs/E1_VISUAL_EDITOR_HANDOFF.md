# BÁO CÁO BÀN GIAO NGHIỆM THU E1 — VÒNG 3 (VISUAL EDITOR TRỰC QUAN TRONG ADMIN)

- **Repository chính duy nhất:** `https://github.com/hoangtunf2/thiep.git` (`origin` — không push `backup`, không merge `main`)
- **Nhánh:** `feat/admin-visual-editor-e1`
- **Commit mã nguồn (E1 Vòng 3):** `a2f6e29` (nối tiếp Vòng 2 `582d52c`)
- **Cloudflare Preview Account:** `hoangtunf2@gmail.com` (`b121ca62de439f52e94e7f9f9d785a3d`, Free Tier — 0 dịch vụ trả phí, 0 R2 billing)
- **Migration D1:** `migrations/0006_media_blobs.sql` đã apply (`✅`) trên `wedding-core-preview-db`
- **Phiên bản Worker Preview đang chạy:**
  - Core API (`https://wedding-core-preview.wedding-core.workers.dev`): Version `e5c2ae15-e6bf-46f1-8859-b7192becb5d7`
  - Templates Preview (`https://wedding-templates-preview.wedding-core.workers.dev`): Version `a4b7215e-face-4363-876d-fdb0d64cf520`
  - Admin Preview (`https://wedding-admin-preview.wedding-core.workers.dev`): Version `07481e89-527c-43c6-a407-9149ea058a02`
- **Ràng buộc an toàn:** Chưa sang E2; chưa merge `main`; `REAL_DELIVERY_ENABLED=false`; toàn bộ test dùng dữ liệu giả.

---

## 1. Xử lý trọn vẹn các chỉ đạo từ Review E1 — Vòng 2 của Dot

### 1.1. P1 — Bảo vệ ảnh nháp & hạn ảnh (`src/routes/public-media.ts`, `src/routes/admin-weddings.ts`, `src/security/validation.ts`)
- **Khóa endpoint khách (`GET /api/v1/public/media/:weddingId/:mediaId`):**
  - Bắt buộc `w.status = 'published'`, `w.purged_at IS NULL`, `w.expires_at IS NOT NULL AND w.expires_at > now`, và `JOIN publication_revisions` kiểm tra `mediaId` có mặt trong `r.validated_content_json` (`images` hoặc `theme.visualOverrides.imageSlots`) của bản đã phát hành hiện tại.
  - Ảnh nháp trước khi publish, ảnh mới thêm vào nháp sau khi publish, ảnh của thiệp hết hạn/thu hồi/archived đều trả **HTTP 404** kèm `Cache-Control: no-store`.
  - Khi gia hạn (extend) thiệp hoạt động lại, endpoint khách trả lại **HTTP 200** với `Cache-Control: no-store` (không dùng `max-age=300` để tránh sống vượt hạn).
- **Tách endpoint xem trước ảnh nháp cho Admin (`GET /api/v1/admin/weddings/:id/media/:mediaId/blob`):**
  - Bắt buộc `Authorization: Bearer <token>` + `assertWeddingMembership` (`401` nếu chưa đăng nhập, `403` nếu không thuộc thiệp), trả `Cache-Control: private, no-store` + `X-Content-Type-Options: nosniff`.
  - Admin Editor (`admin/src/main.ts`, `admin/src/editor-view.ts`, `admin/worker.ts` CSP `img-src 'self' data: blob: https:`) tải ảnh nháp bằng Bearer token qua `fetchAdminMediaBlob` thành `blob:` URL cục bộ trong RAM và thu hồi (`URL.revokeObjectURL`) khi đổi thiệp hoặc đăng xuất.
- **Loại bỏ metadata EXIF / GPS / XMP trước khi lưu (`stripImageMetadata` trong `src/security/validation.ts`):**
  - Strip phía server (authoritative) cho cả **JPEG** (bỏ `APP1..APP15` EXIF/GPS/XMP & `COM`), **PNG** (bỏ `eXIf`, `tEXt`, `zTXt`, `iTXt`, `tIME`), và **WebP** (bỏ chunk `EXIF` & `XMP `, xóa cờ EXIF/XMP trong `VP8X`).
- **Chống vượt giới hạn 30 ảnh khi upload đồng thời:**
  - `POST /api/v1/admin/weddings/:id/media/upload` kiểm tra điều kiện `(SELECT COUNT(*) FROM media_assets WHERE wedding_id = ? AND visibility = 'public') < 30` ngay bên trong câu lệnh `INSERT ... SELECT` nguyên tử cùng batch với `wedding_media_blobs`.

### 1.2. P1 — Album còn 1 ảnh hiển thị tĩnh (không ẩn toàn bộ section)
- `templates/public/templates/noir-editorial/14.0/wb05-live-resolver.js`:
  - Hiển thị `#album-section` khi `plan.albumImages.length >= 1` (trước đây yêu cầu `>= 2`).
  - Khi còn đúng **1 ảnh** (ví dụ thiệp 2 ảnh, xóa `gallery-1` giữ `gallery-2`): gắn class `is-single`, ẩn nút `#album-prev`, `#album-next`, `#album-dots` và giữ nguyên ảnh tĩnh (không chạy carousel); chỉ ẩn toàn bộ `#album-section` khi còn **0 ảnh** (`2 → 1 → 0`), và khôi phục đầy đủ khi Undo / Reset / chọn lại.

### 1.3. Yêu cầu ảnh bổ sung đã chốt với Hoàng
- **Dán ảnh từ clipboard (`Ctrl+V`):** Lắng nghe `paste` khi đang chọn khung ảnh trong Visual Editor, tự động đi qua bộ nén + upload có khóa ngữ cảnh (`editorUploadOpGen` + `expectedSessionGen` + `targetWid`).
- **Kéo/căn trực tiếp trong khung ảnh (Drag-to-pan):** Hỗ trợ `pointerdown`/`pointermove`/`pointerup` trực tiếp trên khung ảnh đang chọn để kéo `posX`/`posY` mượt theo thời gian thực, đồng bộ thanh trượt và ghi Undo/Dirty khi thả tay.
- **Phóng to/thu nhỏ (`1.0×–2.0×`) & Xoay ảnh (`-180°..+180°` + nút nhanh `-90° / 0° / +90°`):**
  - Validate phía server trong `imageSlotOverrideSchema` (`rotate: -180..180`, chặn ngoài khoảng bằng HTTP 400).
  - Lưu theo từng thiệp trong `visualOverrides.imageSlots`, hiển thị đồng nhất `scale(...) rotate(...deg)` giữa Admin Editor và Link khách WB-05 (không méo ảnh, không tràn khung).
- **Hỗ trợ nén ảnh máy tự động trước giới hạn 512 KB (`admin/src/image-compress.ts`):**
  - Ảnh > 512 KB tự động thu kích thước giữ đúng tỷ lệ (`fitDimensionsKeepingAspect`) và nén sang WebP/JPEG qua `<canvas>` (đồng thời loại bỏ EXIF/GPS) trước khi gọi API upload; hoàn toàn Free Tier D1, 0 R2 billing.

---

## 2. Kết quả kiểm thử tự động & E2E live

| Hạng mục kiểm thử | Kết quả | Chi tiết |
| --- | --- | --- |
| Core TypeScript (`npm run typecheck`) | **PASS** | 0 lỗi |
| Core Vitest (`npm test`) | **77 / 77 PASS** | Bổ sung kiểm thử đầy đủ trong `tests/integration/e1-visual-overrides.test.ts`: ảnh nháp trước publish trả 404 (`no-store`), preview Admin đòi auth (401/200 `no-store`), JPEG chứa GPS EXIF bị strip sạch trước khi lưu, publish trả 200 (`no-store`), ảnh nháp thêm sau publish trả 404 trên public, hết hạn → 404, gia hạn → 200, archived → 404, Cron purge xóa sạch `wedding_media_blobs`, validate `rotate` (400 khi ngoài `-180..180`) |
| Admin TypeScript + Build (`admin`) | **PASS** | 0 lỗi, CSP chặt (`script-src 'self'; style-src 'self'; img-src 'self' data: blob: https:`) |
| Admin Unit Tests (`admin`) | **23 / 23 PASS** | Bổ sung test `2 → 1 → 0` album (1 ảnh hiển thị tĩnh `is-single`, 0 ảnh ẩn), đồng bộ `rotate` giữa Editor ↔ WB-05, và `fitDimensionsKeepingAspect` giữ đúng tỷ lệ nén |
| Live Chrome E2E (`scripts/e1-visual-editor-e2e.mjs`) | **PASS** | Chạy trực tiếp trên 3 Worker Preview live: ảnh nháp trả 404 trước publish, Admin tải xem trước qua `blob:` có xác thực, upload PNG từ máy, crop `1.35×` + xoay `90°` trên `gallery-1` hiển thị chuẩn `scale(1.35) rotate(90deg)` trên cả Editor lẫn link khách WB-05, Desktop 1440×900 & Mobile 360/390/430px 0 tràn ngang, 0 lỗi console/CSP, `storage = 0` |

## 3. Ảnh chụp bằng chứng live mới nhất
- `docs/screenshots/e1/01-editor-desktop-1440.png` — Desktop 1440×900 tab Chỉnh sửa thiệp (hiển thị ảnh nháp qua endpoint có xác thực, điều khiển xoay `-90° / 0° / +90°`, hướng dẫn kéo căn & dán `Ctrl+V`).
- `docs/screenshots/e1/02-wb05-with-overrides-390.png` — Link khách WB-05 V14 trên Mobile 390px sau khi phát hành (ảnh tải từ máy, crop/xoay & album hiển thị chuẩn).
