# BÁO CÁO BÀN GIAO NGHIỆM THU E1 — VÒNG 5 (CHUẨN HÓA MỌI ĐỊNH DẠNG ẢNH ĐƯỢC PHÉP)

- **Repository chính duy nhất:** `https://github.com/hoangtunf2/thiep.git` (`origin` — không push `backup`, không merge `main`)
- **Nhánh:** `feat/admin-visual-editor-e1`
- **Commit mã nguồn (E1 Vòng 5):** `49910c2` (nối tiếp Vòng 4 `15d0de3`, không thay đổi Core)
- **Cloudflare Preview Account:** `hoangtunf2@gmail.com` (`b121ca62de439f52e94e7f9f9d785a3d`, Free Tier — 0 dịch vụ trả phí, 0 R2 billing)
- **Migration D1:** `migrations/0006_media_blobs.sql` đã apply (`✅`) trên `wedding-core-preview-db`
- **Phiên bản Worker Preview đang chạy:**
  - Core API (`https://wedding-core-preview.wedding-core.workers.dev`): Version `e5c2ae15-e6bf-46f1-8859-b7192becb5d7`
  - Templates Preview (`https://wedding-templates-preview.wedding-core.workers.dev`): Version `d9000808-e6b7-45c5-bd72-0acfb23bacaf`
  - Admin Preview (`https://wedding-admin-preview.wedding-core.workers.dev`): Version `4fb89a85-c7bc-4363-aef9-7d1f23b68107`
- **Ràng buộc an toàn:** Giữ nguyên phạm vi ảnh, không đổi Core, giữ toàn bộ fix R1–R4 (bảo vệ ảnh nháp, retry hữu hạn, album 1 ảnh, bù phủ khung khi xoay, phân quyền), chưa merge `main`, chưa sang E2, chưa tích hợp mẫu Champagne V12.

---

## 1. Xử lý trọn vẹn chỉ đạo cuối từ Review E1 — Vòng 4 của Dot

### 1.1. P2 — Chuẩn hóa hướng EXIF 1..8 cho cả JPEG (> 64 KiB), PNG (`eXIf`) và WebP (`EXIF`) (`admin/src/image-compress.ts`)
- **Đọc EXIF Orientation thống nhất cho cả 3 định dạng (`readImageExifOrientation`):**
  - **JPEG (`readJpegExifOrientation`):** Quét có giới hạn trên toàn bộ các segment hợp lệ cho tới `SOS (0xDA)` / `EOI (0xD9)` (bỏ hoàn toàn giới hạn `slice(0, 65536)` cũ). Ảnh JPEG có APP15 dài > 64 KiB đứng trước APP1 vẫn đọc chính xác `orientation = 6`.
  - **PNG (`readPngExifOrientation`):** Quét các chunk PNG đến `IEND`, đọc trực tiếp chunk `eXIf` (hỗ trợ cả `II` Little-Endian và `MM` Big-Endian).
  - **WebP (`readWebpExifOrientation`):** Quét các chunk RIFF, đọc chunk `EXIF` (hỗ trợ cả TIFF thô và prefix `Exif\0\0`).
- **Chống xoay hai lần (Zero Double-Rotation) & Giữ nguyên kênh Alpha:**
  - `decodeUprightImageSource` đối chiếu kích thước bitmap đã giải mã từ `createImageBitmap(file)` với kích thước header gốc (`readCodedDimensions` từ `IHDR`/`SOF`) kèm probe 1 lần (`browserAutoOrientsFormat`):
    - Nếu trình duyệt (Chrome/Safari/Firefox hiện đại) đã tự xoay bitmap về đúng hướng đứng → vẽ trực tiếp lên `<canvas>`, **tuyệt đối không xoay lần 2**.
    - Nếu trình duyệt cũ bỏ qua `eXIf`/`EXIF` → tự áp dụng ma trận `applyExifOrientationTransform` cho đủ 8 hướng `1..8`.
  - Khi mã hóa lại trước upload: giữ nguyên kênh trong suốt **alpha** cho PNG (`image/png` → fallback `image/webp`) và WebP (`image/webp` → fallback `image/png`), đồng thời loại sạch EXIF/GPS trước khi gửi lên server.

---

## 2. Kết quả kiểm thử tự động & E2E live

| Hạng mục kiểm thử | Kết quả | Chi tiết |
| --- | --- | --- |
| Core TypeScript (`npm run typecheck`) | **PASS** | 0 lỗi |
| Core Vitest (`npm test`) | **77 / 77 PASS** | Giữ nguyên 100% test Core R1–R4 |
| Admin TypeScript + Build (`admin`) | **PASS** | 0 lỗi |
| Admin Unit Tests (`admin`) | **25 / 25 PASS** | Bổ sung test Vòng 5 trong `admin/tests/admin-unit.test.ts`: JPEG > 66 KiB có APP15 trước APP1 đọc đúng `orientation = 6`; PNG `eXIf` & WebP `EXIF` đọc đúng đủ 8 hướng `1..8` (II & MM, có/không prefix `Exif\0\0`); kiểm tọa độ điểm ảnh đỏ/xanh bất đối xứng `120×70 → 70×120` |
| Live Chrome E2E (`scripts/e1-visual-editor-e2e.mjs`) | **PASS** | Chạy live trên 3 Worker Preview: upload **ảnh PNG đỏ/xanh bất đối xứng `120×70` mang `eXIf orientation = 6` + góc trong suốt `alpha = 0`** qua `#ed-upload-file`; xác nhận bytes đã lưu trên server & preview Admin giải mã ra đúng **`70×120` đứng** (không xoay hai lần), điểm đỏ ở trên `(35,20)`, điểm xanh ở dưới-phải `(55,90)`, góc dưới-trái giữ nguyên `alpha = 0`; Desktop 1440×900 & Mobile 360/390/430px 0 tràn ngang, 0 lỗi console/CSP, `storage = 0` |

## 3. Ảnh chụp bằng chứng live mới nhất
- `docs/screenshots/e1/01-editor-desktop-1440.png` — Desktop 1440×900 tab Chỉnh sửa thiệp với ảnh PNG đỏ/xanh bất đối xứng (`eXIf=6`, alpha) đã chuẩn hóa đứng `70×120` khớp bytes đã lưu.
- `docs/screenshots/e1/02-wb05-with-overrides-390.png` — Link khách WB-05 V14 trên Mobile 390px hiển thị đúng hướng đứng khớp tuyệt đối với Admin.
