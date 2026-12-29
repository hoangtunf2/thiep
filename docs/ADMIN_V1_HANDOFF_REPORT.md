# Báo Cáo Nghiệm Thu Wedding Admin V1 — Vòng 3 (Đóng Review R2 Của Dot)

- **Ngày bàn giao:** 29/12/2026
- **Repository chính duy nhất:** `https://github.com/hoangtunf2/thiep.git` (repo cũ `Hoang1632/thi-p` khóa push)
- **Nhánh:** `feat/admin-v1` (Core C5 giữ nguyên hoàn toàn — không sửa backend, không merge `main`, không bật gửi thật, không mua dịch vụ, không tiếp xúc dữ liệu khách thật)
- **Commit sửa lỗi vòng 3 (mã nguồn, test & ảnh):** `bd23e22e95434b21e1b766c05404b16823973039` (`bd23e22`)
- **Link Web Admin Preview:** `https://wedding-admin-preview.wedding-core.workers.dev` (Worker static `wedding-admin-preview`, Version `0d87156f-0fdc-447c-aed8-840d74dfab22`, chỉ có `env.ASSETS`, `run_worker_first: true`)

---

## 1. Bảng Đối Chiếu Khắc Phục Review Vòng 2 Của Dot

| Lỗi Dot R2 | Cách khắc phục (chỉ frontend `admin/`) | Kiểm chứng trực tiếp | Trạng thái |
|---|---|---|---|
| **P0-1: `await file.text()` & `btn-fill-sample-csv` hash ghi thẳng `state.csvText` không kiểm tra đổi thiệp/phiên** | Tách helper `readCsvFileGuarded()` (`admin/src/app-helpers.ts`): capture `(reqSessionGen, targetWid, targetTab)` trước `await`, đọc `file.text()` và hash `sha256ShortHex` vào biến cục bộ, kiểm tra lại context sau **mọi `await`** trước khi ghi state. | Unit test deferred `file.text()` + đổi A → B và logout/login (cùng quyền): trả `null`, không hash, không ghi đè state B. | **PASS** |
| **P0-2: `await sha256ShortHex` trước `commitCsv`/`previewCsv` và nhiều lô `listAllActiveInviteIds`/`previewDeliveries` có thể dùng token phiên mới** | (1) `apiRequest` (`admin/src/api.ts`) nhận `expectedSessionGen` và chặn ngay trước `fetch` (ném `ABORTED`) nếu phiên đã đổi. (2) `executeCsvCommitGuarded()` kiểm tra context **trước và sau hash**, trước và sau `commitCsv`. (3) Vòng lặp nhiều trang `listAllActiveInviteIds()` và nhiều lô 50 `previewDeliveries()` kiểm tra `expectedSessionGen` + `shouldAbort()` trước **mỗi lô** và dừng ngay khi đổi ngữ cảnh. | Unit test deferred hash + logout/login (cùng quyền): `0` lệnh `fetch`, không gọi `commitCsv`. Unit test 120 invite (3 lô 50+50+20) đổi phiên sau lô 1: dừng ngay sau đúng `1` lệnh `fetch`, lô 2/3 không chạy. | **PASS** |
| **P1: `buildGoogleMapsUrl` nhận mọi URL `http(s)` và fallback dùng `/maps/search` thay vì directions** | Thêm `isValidGoogleMapsUrl()` chỉ cho phép hostname chính chủ Google Maps (`maps.google.com`, `www.google.com/maps*`, `google.com/maps*`, `maps.app.goo.gl`, `goo.gl/maps*`); từ chối URL ngoài (như `https://evil.example/...`) và fallback sang chuẩn chỉ đường `https://www.google.com/maps/dir/?api=1&destination=...` (không API key, không nhúng bản đồ). | Unit test + Chrome E2E Desktop & Mobile (390×844): xác nhận link `maps/dir/?api=1&destination=...`, `target="_blank"`, không tràn ngang mobile. | **PASS** |

---

## 2. Kết Quả Kiểm Thử Tuần Tự (Đủ Điều Kiện Đóng Vòng)

- **`admin/`:**
  - `npm run typecheck`: **PASS** (0 lỗi)
  - `npm test`: **PASS — 9/9 tests** (giữ nguyên toàn bộ 6 test R1 + 3 test R2 mới: deferred `file.text()` + đổi A→B & relogin, deferred hash + relogin chặn `commitCsv`, multi-chunk 120-invite `previewDeliveries` dừng trước lô 2, cùng mở rộng test Google Maps directions + reject evil host)
  - `npm run build`: **PASS** (`index-CMyJ6bEm.js` — `20.31 kB gzip`)
- **Chrome Headless E2E (Desktop 1440×900 & Mobile 390×844 trên live `wedding-admin-preview`):**
  - Tạo thiệp thật qua modal UI (`ui-r3-02716d`), Google Maps directions URL đạt cả Desktop & Mobile (0 tràn ngang), đổi A → B xóa sạch CSV & sửa CSV bắt xem trước lại, màn Quản lý tài khoản (`couple_viewer` mặc định + checkbox xác nhận), đăng nhập/đăng xuất tài khoản thử Hoàng (`hoang-preview@example.invalid`), **0 lỗi console, 0 exception, `localStorage=0`, `sessionStorage=0`**.
- **Hồi quy Core:**
  - `npm run typecheck`: **PASS**
  - `npm test`: **PASS — 21/21 suites, 76/76 tests** (Core C5 không thay đổi).
- **Bảo mật & Bí mật:** Không commit `.env.preview.local`, không ghi mật khẩu/token vào repo/log/chat; ghi nhận yêu cầu rà bí mật/CI secret scan giữ ở tài liệu bảo mật riêng cho bước kế tiếp.
