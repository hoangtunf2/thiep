# BÁO CÁO BÀN GIAO NGHIỆM THU E1 — VÒNG 2 (VISUAL EDITOR TRỰC QUAN TRONG ADMIN)

- **Repository chính duy nhất:** `https://github.com/hoangtunf2/thiep.git` (`origin` — không push `backup`, không merge `main`)
- **Nhánh:** `feat/admin-visual-editor-e1`
- **Commit mã nguồn (E1 Vòng 2):** `582d52c`
- **Cloudflare Preview Account:** `hoangtunf2@gmail.com` (`b121ca62de439f52e94e7f9f9d785a3d`, Free Tier — 0 dịch vụ trả phí, 0 R2 billing)
- **Migration D1 mới:** `migrations/0006_media_blobs.sql` đã apply thành công (`✅`) lên `wedding-core-preview-db` (`ce24ad89-5afb-4156-9100-a372b8a21e8c`)
- **Phiên bản Worker Preview đang chạy:**
  - Core API (`https://wedding-core-preview.wedding-core.workers.dev`): Version `cbb054f4-d05e-4e6f-b497-15bc801bf7aa`
  - Templates Preview (`https://wedding-templates-preview.wedding-core.workers.dev`): Version `bf980ef1-5d8b-414c-b6f4-f63fda001045`
  - Admin Preview (`https://wedding-admin-preview.wedding-core.workers.dev`): Version `3b7292b1-e3f7-4e0e-bab6-b828d722e2e8`
- **Ràng buộc an toàn:** Chưa sang E2; chưa merge `main`; `REAL_DELIVERY_ENABLED=false`; toàn bộ test dùng dữ liệu giả.

---

## 1. Xử lý trọn vẹn 4 hạng mục từ Review E1 — Vòng 1 của Dot

### 1.1. P1 — Khóa quyền sở hữu ảnh trong `visualOverrides.imageSlots` (Media Membership Check)
- **Server (`PATCH` & `publish`):**
  - `src/domain/weddings/service.ts` bổ sung `validateAndCanonicalizeVisualOverridesMedia(db, weddingId, theme)` chạy ngay trong `PATCH /api/v1/admin/weddings/:id` (`src/routes/admin-weddings.ts`).
  - Mọi `imageSlots` có `mode: "selected"` (hoặc `mediaId` / `url`) đều bị kiểm tra chặt đối chiếu với bảng `media_assets` có `wedding_id = :weddingId` và `visibility = 'public'`.
  - Từ chối ngay bằng **HTTP 400** đối với: ảnh `private` của chính thiệp đó, ảnh thuộc thiệp khác (Wedding B), hoặc URL ngoài chưa đăng ký trong kho ảnh của thiệp.
  - Chuẩn hóa lại `mediaId` và `url` canonical khi lưu và lọc lại lần cuối khi tạo snapshot trong `buildValidatedWeddingSnapshot`.
- **Guest Renderer (`templates/public/templates/noir-editorial/14.0/wb05-live-resolver.js`):**
  - `planWb05WeddingImages` chỉ giao (intersect) `imageSlots` với danh sách ảnh `public` của chính thiệp trả về từ API; URL lạ bị loại bỏ hoàn toàn.

### 1.2. P1 — Đồng bộ 100% khung xem trước Admin Editor ↔ Link khách WB-05 (3-State Slot Parity)
- Hợp nhất bộ giải khung ảnh 3 trạng thái (`unset` / `selected` / `cleared`) tại:
  - `admin/src/editor-schema.ts` → `resolveEffectiveImageSlots(publicMedia, imageSlots)`
  - `templates/public/templates/noir-editorial/14.0/wb05-live-resolver.js` → `planWb05WeddingImages(images, imageSlotsOverride)`
- Ngay khi mở tab **Chỉnh sửa thiệp** (kể cả khi chưa lưu override nào), khung điện thoại giữa và bảng thuộc tính bên phải (`admin/src/editor-view.ts`) hiển thị **đúng tuyệt đối** ảnh hiệu lực mà khách sẽ thấy (`hero`, `arch`, `gallery-1..4`), kèm nhãn trạng thái rõ ràng:
  - `Mặc định từ kho ảnh (khớp link khách)`
  - `Đã chọn riêng cho khung này`
  - `Đã ẩn ảnh khỏi khung này`
  - `Chưa có ảnh công khai`

### 1.3. P1 — Sửa crop/zoom ở `gallery-1` giữ nguyên ảnh mặc định & không xóa `gallery-2..4`
- Chỉnh `zoom` / `posX` / `posY` trên một khung chưa chọn ảnh riêng (`mode: "unset"`) **không** gán `url: ""` và **không** làm mất các khung album anh em.
- Khi bấm **Xóa ảnh khỏi khung** (`mode: "cleared"`), chỉ ẩn duy nhất khung đó mà giữ nguyên các khung còn lại; bấm **Khôi phục khung** trả lại đúng mặc định.

### 1.4. Tải ảnh trực tiếp từ máy tính (Free Tier D1 — 0 R2 billing, tự dọn khi hết hạn)
- **Lưu trữ D1 Free Tier (`migrations/0006_media_blobs.sql`):**
  - Tạo bảng `wedding_media_blobs (media_id, wedding_id, content_type, byte_size, data BLOB, created_at)` với `ON DELETE CASCADE`.
- **Endpoint tải lên (`POST /api/v1/admin/weddings/:id/media/upload`):**
  - Kiểm tra RBAC (`owner` / `editor`), khóa thiệp hết hạn/đã dọn (`410`), giới hạn tối đa 30 ảnh công khai/thiệp, giới hạn dung lượng `≤ 512 KB`.
  - Kiểm tra **magic bytes thực tế** (`detectSafeImageContentType` trong `src/security/validation.ts`) chỉ chấp nhận JPEG, PNG, WebP (chặn SVG/HTML/text giả mạo đuôi ảnh bằng HTTP 400).
  - Ghi atomic vào `media_assets` + `wedding_media_blobs` trong một `db.batch()`.
- **Endpoint phục vụ ảnh công khai (`GET /api/v1/public/media/:weddingId/:mediaId` — `src/routes/public-media.ts`):**
  - Fail-closed: chỉ trả `200` khi ảnh là `public`, thiệp chưa `purged_at` và chưa hết hạn (`expires_at > now`); ngược lại trả `404`.
  - Header an toàn: `X-Content-Type-Options: nosniff`, `X-Robots-Tag: noindex, nofollow`.
- **Tự dọn khi hết hạn 15 ngày (`src/security/rate-limit.ts`):**
  - Cron `runLifecycleCleanup` xóa `wedding_media_blobs` trong cùng batch purge nguyên tử của thiệp hết hạn.
- **UI & Chống lệch ngữ cảnh trên Admin (`admin/src/editor-view.ts`, `admin/src/main.ts`, `admin/src/api.ts`):**
  - Có nút chọn file từ máy (`accept="image/jpeg,image/png,image/webp"`), kiểm tra loại file & `≤ 512 KB` ở client, hiện ảnh xem trước cục bộ khi đang tải.
  - Bảo vệ bằng `editorUploadOpGen` + `expectedSessionGen` + `targetWid`: đổi từ Thiệp A sang Thiệp B hoặc đăng xuất trong lúc đang upload sẽ hủy bỏ kết quả cũ, không gắn nhầm ảnh A vào B.

---

## 2. Kết quả kiểm thử tự động & E2E thực tế

| Hạng mục kiểm thử | Kết quả | Chi tiết |
| --- | --- | --- |
| Core TypeScript (`npm run typecheck`) | **PASS** | 0 lỗi |
| Core Vitest (`npm test`) | **77 / 77 PASS** | Bao gồm test mới trong `tests/integration/e1-visual-overrides.test.ts`: chặn ảnh private/thiệp B/URL ngoài (400), upload PNG thật (201) + serve `nosniff` (200), chặn SVG giả mạo & file >512 KB (400), hết hạn trả 404 + Cron purge xóa sạch `wedding_media_blobs` |
| Admin TypeScript + Build (`admin`) | **PASS** | 0 lỗi, 100% CSP `style-src 'self'` (CSSOM) |
| Admin Unit Tests (`admin`) | **22 / 22 PASS** | Kiểm đối chiếu 100% parity `resolveEffectiveImageSlots` ↔ `planWb05WeddingImages` với 0/1/2/3/4 ảnh, crop-only `gallery-1` giữ nguyên `gallery-2..4`, ẩn 1 khung, chặn URL ngoài, và session guard khi upload |
| Live Chrome E2E (`scripts/e1-visual-editor-e2e.mjs`) | **PASS** | Chạy trực tiếp trên 3 Worker Preview live: kiểm HTTP 400 URL ngoài, parity trước override, upload PNG từ máy qua `#ed-upload-file` vào `hero`, crop-only `1.35×` trên `gallery-1` giữ nguyên đủ 3 ảnh album trên link khách, 360/390/430px & 1440×900 0 tràn ngang, 0 lỗi console/CSP, `localStorage`/`sessionStorage` = 0 |

## 3. Ảnh chụp bằng chứng live mới nhất
- `docs/screenshots/e1/01-editor-desktop-1440.png` — Màn hình Desktop 1440×900 tab Chỉnh sửa thiệp (đã có nút tải ảnh từ máy, trạng thái khung ảnh 3 trạng thái, xem trước khớp link khách).
- `docs/screenshots/e1/02-wb05-with-overrides-390.png` — Link khách WB-05 V14 trên Mobile 390px hiển thị ảnh PNG vừa tải từ máy, tên tiếng Việt dài + màu/font override và album được bảo toàn.
