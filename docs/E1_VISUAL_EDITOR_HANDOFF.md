# BÁO CÁO BÀN GIAO NGHIỆM THU E1 — VÒNG 4 (VISUAL EDITOR TRỰC QUAN TRONG ADMIN)

- **Repository chính duy nhất:** `https://github.com/hoangtunf2/thiep.git` (`origin` — không push `backup`, không merge `main`)
- **Nhánh:** `feat/admin-visual-editor-e1`
- **Commit mã nguồn (E1 Vòng 4):** `15d0de3` (nối tiếp Vòng 3 `a2f6e29`, không thay đổi Core ngoài phạm vi ảnh)
- **Cloudflare Preview Account:** `hoangtunf2@gmail.com` (`b121ca62de439f52e94e7f9f9d785a3d`, Free Tier — 0 dịch vụ trả phí, 0 R2 billing)
- **Migration D1:** `migrations/0006_media_blobs.sql` đã apply (`✅`) trên `wedding-core-preview-db`
- **Phiên bản Worker Preview đang chạy:**
  - Core API (`https://wedding-core-preview.wedding-core.workers.dev`): Version `e5c2ae15-e6bf-46f1-8859-b7192becb5d7`
  - Templates Preview (`https://wedding-templates-preview.wedding-core.workers.dev`): Version `d9000808-e6b7-45c5-bd72-0acfb23bacaf`
  - Admin Preview (`https://wedding-admin-preview.wedding-core.workers.dev`): Version `2e28a5ba-f732-4de4-8072-3baa419184b2`
- **Ràng buộc an toàn:** Giữ nguyên toàn bộ fix R1–R3, bảo vệ ảnh nháp, album 1 ảnh; chưa sang E2; chưa merge `main`; `REAL_DELIVERY_ENABLED=false`; dữ liệu giả.

---

## 1. Xử lý trọn vẹn 3 điểm ảnh từ Review E1 — Vòng 3 của Dot

### 1.1. P1 — Chuẩn hóa hướng EXIF 1..8 trước khi bỏ metadata & dùng bytes đã lưu cho preview (`admin/src/image-compress.ts`, `admin/src/main.ts`)
- Bổ sung bộ phân tích EXIF Orientation JPEG đầy đủ cả Little-Endian (`II`) lẫn Big-Endian (`MM`) (`readJpegExifOrientation`), tính kích thước đứng (`computeOrientedDimensions` đảo `width ↔ height` cho orientation `5..8`), và ma trận biến đổi 8 hướng (`applyExifOrientationTransform`).
- Trong `prepareImageFileForUpload`: mọi ảnh JPEG (kể cả file nhẹ `≤ 512 KB`) đều được chuẩn hóa pixel theo đúng hướng EXIF `1..8` qua `createImageBitmap(file, { imageOrientation: "none" })` + `applyExifOrientationTransform` lên `<canvas>` trước khi nén/upload (vừa xoay pixel về đúng chiều đứng/ngang vừa loại bỏ sạch EXIF/GPS từ client lẫn server).
- Trong `admin/src/main.ts`: bỏ việc gán `URL.createObjectURL(prepared.file)` trực tiếp vào cache sau upload; Admin Editor tải preview từ đúng bytes đã lưu trên server qua endpoint có xác thực `GET /api/v1/admin/weddings/:id/media/:mediaId/blob` → đảm bảo ảnh Admin và Link khách khớp tuyệt đối từng byte.

### 1.2. P1 — Chặn vòng lặp tải ảnh vô hạn khi offline / 401 / 404 (`admin/src/media-hydrator.ts`, `admin/src/main.ts`, `admin/src/editor-view.ts`)
- Tách bộ `MediaBlobHydrator` khóa theo bộ `(sessionGen, weddingId, mediaId)` với trạng thái `loading | loaded | error`:
  - **Dedupe chặt:** Mỗi `mediaId` chỉ gọi fetch tự động tối đa **1 lần** trong phiên/thiệp đó; khi gặp `401 / 404 / offline`, ghi nhận trạng thái `error` và **không** tự động gọi lại dù `render()` chạy lại.
  - Chỉ gọi `onStateChanged` (re-render) khi có thay đổi trạng thái thực sự, không gây render vô hạn hay mất focus.
  - Khi có ảnh lỗi, hiển thị nút thủ công **↻ Thử tải lại ảnh** (`#btn-editor-retry-media`) để người dùng chủ động thử lại 1 lần có kiểm soát.
  - Khi đổi thiệp hoặc đăng xuất, `reset()` tăng `generation`, hủy kết quả đang chạy và thu hồi (`URL.revokeObjectURL`) toàn bộ ObjectURL.

### 1.3. P2 — Bù tỷ lệ phủ khung khi xoay ảnh & kéo pan đúng hướng xoay (`admin/src/editor-schema.ts`, `admin/src/editor-view.ts`, `templates/public/templates/noir-editorial/14.0/wb05-live-resolver.js`)
- Áp dụng chung công thức hình học phủ khung tuyệt đối `computeCoverScaleForRotation(boxW, boxH, zoom, rotateDeg)` cho cả Admin Editor lẫn Link khách WB-05:
  - `s_min = max(|cos θ| + (H/W)|sin θ|, |cos θ| + (W/H)|sin θ|)` → `effectiveScale = zoom * s_min`.
  - Ví dụ khung `300×450` xoay `90°`: ở `zoom = 1.0` tự bù `1.5×` (`300 × 1.5 = 450px`, 0px viền trống); ở `zoom = 1.35` bù `2.025×`; ở `0°` / `180°` giữ nguyên `zoom`.
- Bổ sung `mapRotatedDragDelta(dx, dy, rotateDeg)` trong `admin/src/editor-schema.ts` & `admin/src/main.ts` để kéo pan trực tiếp trong khung ảnh đang xoay luôn di chuyển đúng chiều mắt nhìn.

---

## 2. Kết quả kiểm thử tự động & E2E live

| Hạng mục kiểm thử | Kết quả | Chi tiết |
| --- | --- | --- |
| Core TypeScript (`npm run typecheck`) | **PASS** | 0 lỗi |
| Core Vitest (`npm test`) | **77 / 77 PASS** | Giữ nguyên toàn bộ test R1–R3, bảo vệ ảnh nháp, EXIF strip, expiry/extend/purge |
| Admin TypeScript + Build (`admin`) | **PASS** | 0 lỗi |
| Admin Unit Tests (`admin`) | **24 / 24 PASS** | Bổ sung test Vòng 4 trong `admin/tests/admin-unit.test.ts`: parse đủ EXIF `1..8` (II & MM) + `computeOrientedDimensions(120, 70, 6) -> 70×120` + 8 transform; test `MediaBlobHydrator` giả lập offline/404 với `onStateChanged` gọi lại `hydrate` → đúng 1 fetch/mediaId, 0 vòng lặp, có manual retry & reset thu hồi ObjectURL; test đối chiếu 100% `computeCoverScaleForRotation` giữa Admin ↔ WB-05 ở `0°/45°/90°/180°` cho khung dọc/ngang + `mapRotatedDragDelta` |
| Live Chrome E2E (`scripts/e1-visual-editor-e2e.mjs`) | **PASS** | Chạy live trên 3 Worker Preview: xác nhận ảnh nháp 404 trước publish, Admin tải preview từ bytes đã lưu qua `blob:`, crop `1.35×` + xoay `90°` trên `gallery-1` áp đúng hệ số phủ khung (`≥ 1.7` trên khung 3:4 Editor và `1.6895` trên khung 4:5 album WB-05), Desktop 1440×900 & Mobile 360/390/430px 0 tràn ngang, 0 lỗi console/CSP, `storage = 0` |

## 3. Ảnh chụp bằng chứng live mới nhất
- `docs/screenshots/e1/01-editor-desktop-1440.png` — Desktop 1440×900 tab Chỉnh sửa thiệp (đã bù phủ khung khi xoay, tải preview từ bytes đã lưu, 0 vòng lặp).
- `docs/screenshots/e1/02-wb05-with-overrides-390.png` — Link khách WB-05 V14 trên Mobile 390px (khớp hoàn toàn với Admin, 0 viền trống khi xoay).
