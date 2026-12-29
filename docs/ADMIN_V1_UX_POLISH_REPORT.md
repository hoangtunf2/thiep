# Báo Cáo Bàn Giao (Vòng 3 — Đóng P0/1 & P1) — Wedding Admin V1 UX Polish

- **Repository duy nhất:** `https://github.com/hoangtunf2/thiep.git` (không push `backup`, không merge `main`)
- **Nhánh:** `feat/admin-v1-ux-polish`
- **Code Commit SHA:** `46d39db`
- **Live Admin Preview:** `https://wedding-admin-preview.wedding-core.workers.dev` (Worker Version `a803164a-9180-4adc-b58c-1ad4a083b7e2`, chỉ gắn `env.ASSETS`, bundle `index-DC0Jf4iw.js` 108.88 kB & `index-FaqXbfwX.css` 19.74 kB — **giữ nguyên 100% thẩm mỹ Desktop đã duyệt**)
- **Live Core API Preview:** `https://wedding-core-preview.wedding-core.workers.dev` (giữ nguyên 100%, 0 thay đổi API/D1/Cron)
- **Phạm vi dữ liệu:** 100% dữ liệu giả lập (synthetic), chưa gửi SMS/Messenger thật.

---

## 1. Đã đóng dứt điểm 2 lỗi nghiệp vụ từ Review R2 (không đổi thẩm mỹ)

### 1.1. P0/1 — Bảo toàn bản nháp mới khi đang phát hành (`admin/src/main.ts`, `admin/src/app-helpers.ts`)
- **Khóa form trong lúc lưu/phát hành:** `renderCoupleTab` và `renderAppearanceTab` khóa toàn bộ ô nhập khi `state.savingDraft || state.publishingWedding`.
- **Bảo toàn bản nháp mới theo `draftMutationVersion`:**
  - `executePublishWeddingGuarded` đối chiếu `deps.getDraftVersion() !== publishedDraftVersion` sau khi `publishFn` trả về (deferred ACK) để trả cờ `hasNewerEditsAfterPublish`.
  - `openWeddingDetail(wid, tab, { preserveDirtyDraft })` giữ nguyên `state.editDraft` và `state.hasUnsavedChanges = true` nếu có sửa đổi mới phát sinh trong lúc tải lại — chỉ cập nhật metadata thiệp (`status`, `expiresAt`, `publishedRevisionId`), **không ghi đè sửa đổi mới và không tự động phát hành bản mới**.
- **Unit tests bổ sung:** Deferred publish ACK + gõ sửa đổi mới (không ghi đè, không tự phát hành), lỗi publish API (500), và đổi ngữ cảnh A → B / đổi phiên trong lúc đang phát hành.

### 1.2. P1 — Ngữ nghĩa thống kê Phản hồi & Giữ phân trang khi trang lọc rỗng (`admin/src/app-helpers.ts`, `admin/src/main.ts`)
- **Tổng hợp toàn thiệp từ `summaryByEvent` (dữ liệu API thật, không mở rộng hợp đồng API):**
  - `computeResponseMetrics` cộng tổng toàn bộ trang từ `summaryByEvent` với đơn vị rõ ràng **`lượt`** (theo buổi) và **`người dự tiệc`**; hiển thị bảng phụ thu gọn theo từng sự kiện khi thiệp có từ 2 buổi trở lên.
  - **Đếm `Chờ trả lời` trung thực, không bịa tổng:**
    - Khi toàn bộ lượt phản hồi nằm trong trang hiện tại (`rsvps.length >= total`): đếm chính xác theo distinct `guestId` (`new Set(rsvps.map(r => r.guestId)).size`), nên với 2 khách mà 1 khách trả lời 2 buổi vẫn báo đúng **`1 khách` chờ trả lời** (`1/2 khách đã trả lời`).
    - Khi thiệp có 1 sự kiện duy nhất: mỗi khách tối đa 1 lượt nên tính chính xác `totalGuests - total`.
    - Khi thiệp có nhiều buổi và trải dài nhiều trang (51+ lượt): trả `pendingGuests = null` và ghi rõ phạm vi (`Nhiều buổi (55 lượt / 40 khách) — xem chi tiết theo từng buổi`), tuyệt đối không bịa số khách duy nhất.
- **Giữ thanh phân trang kể cả khi trang lọc rỗng (`shouldShowRsvpPagination`):**
  - Luôn hiển thị `.pagination-bar` (`← Trang trước` / `Trang sau →`) khi `total > 0` kể cả khi tab lọc hiện tại (ví dụ `"Tham dự"`) có 0 dòng trên trang 1 (do trang 1 chỉ toàn `"Không tham dự"`).
- **Unit tests bổ sung:** 2 buổi / 2 khách / 1 khách trả lời cả 2 buổi (`pendingGuests = 1`); 55 lượt trên 2 buổi với trang 1 toàn `"declined"` (`attendingResponses = 28` từ `summaryByEvent`, `pendingGuests = null`, `shouldShowRsvpPagination = true`).

---

## 2. Kết quả kiểm thử tự động & Chrome E2E Desktop

- **Admin (`admin/`):** `tsc --noEmit` **0 lỗi**, `vitest run` **15/15 tests PASS** (giữ nguyên toàn bộ 13 test cũ + 2 suite test mới cho R2 P0/1 & P1), `vite build` **PASS**.
- **Core API (gốc repo):** `tsc --noEmit` **0 lỗi**, `vitest run` **21/21 file, 76/76 tests PASS**.
- **Chrome Headless E2E (`1366×768` & `1440×900`) trên `wedding-admin-preview`:**
  - PASS 100%: `overflow = false`, `bodyFont = 15px`, `minBtnHeight = 44px`, `sidebar = 228px`, 1 primary CTA trên Dashboard, 0 lỗi console/CSP/exception, `localStorage = 0`, `sessionStorage = 0`.
  - Ảnh Desktop mới nhất: `docs/screenshots/after/01-login-desktop.png`, `03-dashboard-desktop.png` (`1366×768`), `03-dashboard-1440x900.png` (`1440×900`), `04-detail-couple-desktop.png`, `05-detail-expiry-desktop.png`, `06-detail-guests-desktop.png`, `07-detail-responses-desktop.png`, `08-admin-users-desktop.png`.
