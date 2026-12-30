# BÁO CÁO BÀN GIAO TÍCH HỢP MẪU CHAMPAGNE PAPER V18 (`champagne-paper@18.0`)

- **Repository chính duy nhất:** `https://github.com/hoangtunf2/thiep.git` (`origin` — không push `backup`, không merge `main`)
- **Nhánh tích hợp riêng:** `feat/template-champagne-v18` (tách từ nhánh E1 Vòng 5 `b5ccc3c`)
- **Commit mã nguồn:** `1f42244`
- **Cloudflare Preview Account:** `hoangtunf2@gmail.com` (`b121ca62de439f52e94e7f9f9d785a3d`, Free Tier — 0 dịch vụ trả phí, 0 R2 billing)
- **URL Preview tĩnh mẫu Champagne Paper V18:** `https://wedding-templates-preview.wedding-core.workers.dev/templates/champagne-paper/18.0/`
- **Phiên bản Worker Preview đang chạy:**
  - Core API (`https://wedding-core-preview.wedding-core.workers.dev`): Version `de268852-b6db-41ac-8550-bc9a39b45ce3`
  - Templates Preview (`https://wedding-templates-preview.wedding-core.workers.dev`): Version `453fd9df-9d26-4b74-89df-c4fcbe313f83`
  - Admin Preview (`https://wedding-admin-preview.wedding-core.workers.dev`): Version `984b5bae-69db-48d7-9b58-cb6a75ff0dc8`
- **Ràng buộc an toàn:** Giữ nguyên WB-05 (`noir-editorial@14.0`), không phá vỡ hợp đồng DTO V1, chưa merge `main`, `REAL_DELIVERY_ENABLED=false`, không gửi dữ liệu thật, không phân phối file ghi âm demo.

---

## 1. Hạng mục đã triển khai

### 1.1. Đăng ký mẫu `champagne-paper@18.0` đầy đủ từ Router → Catalog → Editor
- **Template Registry (`admin/src/template-registry.ts`):** Đăng ký `id: "champagne-paper"`, `version: "18.0"`, `code: "CP-18"`, các alias hợp lệ (`CP-18`, `V18`, `champagne-paper`, `champagne-paper@18.0`) và URL preview chính thức. Giữ nguyên chặn URL web tùy ý và chặn phiên bản chưa đăng ký (`champagne-paper@19.0`).
- **Renderer Registry & Bootstrap (`templates/public/renderer-registry.js`, `templates/public/guest-bootstrap.js`):**
  - Điều phối chặt theo cặp `(template.id, template.version)` tới `champagne-paper@18.0` với CSS/JS riêng (`theme.css?v=18`, `champagne-live-resolver.js`, `motion.js?v=18`), không trộn JS chung với WB-05.
  - Không dùng `<base href>`; nạp stylesheet riêng để font `cormorant.woff2` / `great-vibes.woff2` và lớp ảnh tay alpha phân giải chuẩn trên `/i/<token>`.
- **Visual Editor (`admin/src/editor-schema.ts`, `admin/src/editor-view.ts`, `admin/src/main.ts`):**
  - Khai báo `CHAMPAGNE_V18_EDITABLE_SCHEMA` khớp `editable-manifest.json` (`hero.photo`, `hero.copy`, `couple.groom`, `couple.bride`, `welcome.copy`, `venue.photo`, `dress.copy`, `footer.copy`, mục đọc từ Core `calendar`, và mục **Nhạc nền thiệp (tùy chọn)**).
  - Hỗ trợ đầy đủ kéo căn (drag-to-pan), phóng to/thu nhỏ, xoay bù phủ khung, tải/dán ảnh từ máy có chuẩn hóa EXIF 1..8, Undo/Redo, lưu nháp và phát hành ghim snapshot đúng phiên bản `champagne-paper@18.0`.

### 1.2. Giữ nguyên giao diện, hiệu ứng V18 & tách sạch Demo ↔ Runtime
- **Demo tĩnh (`index.html`) tách biệt hoàn toàn với Runtime (`guest.html`):**
  - `guest.html` đã loại bỏ 100% ảnh cô dâu/chú rể/địa điểm minh họa và tên/ngày/địa điểm mẫu (`Minh Khang`, `An Nhi`, `Bạn Gia Hân`, `20.06.2027`).
  - Giữ nguyên 100% cơ chế **xé giấy một chiều** (kéo dở giữ nguyên trạng thái, kéo ngược không khép, kéo tiếp mở hết), cuộn giấy đồng bộ, chữ hero theo tiến độ (`<span class="hero-line">`), lời mời hiện từng ký tự (`Intl.Segmenter('vi')`), **hai tay alpha độc lập** (`hands-background-1080.webp`, `hands-groom-alpha.webp`, `hands-bride-alpha.webp`), chữ ký cuối đồng bộ 2 tên và font tiếng Việt đầy đủ dấu.
- **Đồng bộ dữ liệu thực theo sự kiện được mời (`champagne-live-resolver.js`):**
  - Toàn bộ text dùng `textContent` (không `innerHTML`), `hero.copy` nhiều dòng tái tạo `<span class="hero-line">` chuẩn.
  - Ngày cưới, lịch tháng + ngày đánh dấu (`.marked`), địa điểm, nút **Chỉ đường** (Google Maps an toàn), lịch trình (hỗ trợ đa buổi lễ/tiệc) và **đồng hồ đếm ngược** đồng bộ theo `events[]` và múi giờ sự kiện (ngày đã qua = `00`).
  - `/api/v1/public/invitation/open` chỉ ghi nhận **1 lần duy nhất sau khi xé mở hết giấy** (`#cover` ẩn).

### 1.3. Nhạc nền tùy chọn theo từng thiệp (Free Tier D1 — mặc định im lặng)
- **Mặc định im lặng:** `#wedding-music` không có `src`, không kèm bản ghi âm trong kho mã nguồn, không có nút điều khiển theo đúng bản V18 đã chốt.
- **API upload & bảo vệ phân quyền riêng (`src/routes/admin-weddings.ts`, `src/routes/public-media.ts`, `src/domain/weddings/service.ts`):**
  - Endpoint `POST /api/v1/admin/weddings/:id/audio/upload` (RBAC `owner`/`editor`, khóa thiệp hết hạn/đã dọn `410`, giới hạn `≤ 1 MB`, kiểm tra magic bytes thật cho MP3/M4A/OGG/WAV).
  - Lưu bằng `media_assets` (`object_key = 'audio-...'`) + `wedding_media_blobs`, **loại trừ hoàn toàn khỏi `dto.wedding.images[]`** để không lẫn vào kho ảnh.
  - Kiểm tra chặt quyền sở hữu `theme.optionalMusic` ở `PATCH` và `publish` (từ chối nhạc của thiệp khác bằng **HTTP 400**).
  - Endpoint công khai `GET /api/v1/public/media/:weddingId/:mediaId` chỉ phục vụ nhạc khi thiệp đã publish, còn hạn và `optionalMusic.enabled = true` khớp snapshot (`Cache-Control: no-store`); nhạc nháp/hết hạn/thu hồi trả **404** và tự xóa sạch bởi Cron 15 ngày.
  - Khi mở hết giấy: chỉ phát **1 lần duy nhất (~20 giây)** có fade vào/ra mượt; lỗi mạng hoặc trình duyệt chặn autoplay tuyệt đối không cản trở mở thiệp.

---

## 2. Kết quả kiểm thử tự động & E2E live

| Hạng mục kiểm thử | Kết quả | Chi tiết |
| --- | --- | --- |
| Core TypeScript (`npm run typecheck`) | **PASS** | 0 lỗi |
| Core Vitest (`npm test`) | **78 / 78 PASS** | Gồm test mới `tests/integration/champagne-v18-audio.test.ts`: chặn file giả mạo audio (400), nhạc nháp trước publish trả 404 (`no-store`), chặn gán chéo nhạc sang thiệp B (400), loại audio khỏi `images[]`, publish trả 200 (`audio/mpeg`, `no-store`, `nosniff`), hết hạn trả 404 + Cron purge xóa sạch blob |
| Admin TypeScript + Build (`admin`) | **PASS** | 0 lỗi |
| Admin Unit Tests (`admin`) | **26 / 26 PASS** | Gồm test mới cho `champagne-paper@18.0`: catalog/alias/URL, `renderer-registry.js` giữ song song WB-05 & V18, `guest.html` sạch ảnh/tên demo nhưng giữ nguyên 2 lớp tay alpha, `planChampagneV18Images` chặn URL lạ & không đoán ảnh địa điểm |
| Live Chrome E2E Champagne V18 (`scripts/champagne-v18-e2e.mjs`) | **PASS** | Chạy live trên 3 Worker Preview: sửa `hero.copy` 3 dòng + lưu + phát hành trên Admin 1440×900; mở link khách Mobile 390px kiểm xé dở 35% giữ `paused`, kéo ngược không khép, kéo tiếp mở hết 100%, 3 `.hero-line` nguyên vẹn, lịch đánh dấu đúng ngày 14/11/2027, 2 sự kiện trên timeline, ảnh địa điểm thiếu tự ẩn, 2 lớp tay alpha đầy đủ, 360/390/430px 0 tràn ngang, 0 lỗi console/CSP, `storage = 0` |
| Live Chrome E2E WB-05 Regression (`scripts/e1-visual-editor-e2e.mjs`) | **PASS** | Xác nhận mẫu WB-05 V14 hoạt động nguyên vẹn không ảnh hưởng (Desktop 1440 + Mobile 360/390/430, 0 lỗi) |

## 3. Ảnh chụp bằng chứng live
- `docs/screenshots/champagne-v18/01-admin-editor-v18-1440.png` — Admin Visual Editor (1440×900) đang chỉnh sửa mẫu Champagne Paper V18.
- `docs/screenshots/champagne-v18/02-v18-tear-paused-390.png` — Link khách Champagne V18 (390px) đang dừng giữa chừng ở trạng thái xé dở (`paused`, không khép ngược).
- `docs/screenshots/champagne-v18/03-v18-opened-390.png` — Link khách Champagne V18 (390px) sau khi xé mở hoàn toàn.
