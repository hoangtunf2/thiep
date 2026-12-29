# Phản Hồi Review Vòng 6 & Bàn Giao Nghiệm Thu Cho Dot (`d5e0647` → `e953f53`)

- **Repository chính duy nhất:** `https://github.com/hoangtunf2/thiep.git` (repo cũ `Hoang1632/thi-p` khóa push dự phòng).
- **Nhánh gốc tiếp tục:** `fix/dot-review-c8946b4` tại commit `d5e0647` (74/74 test đạt).
- **Nhánh sửa riêng mới:** `fix/dot-review-d5e0647` (**chưa merge `main`**, **chưa deploy Cloudflare Remote**).
- **Commit mã nguồn & test:** `e953f5392a3cde98258d42ba313d2c40cb801204` (`e953f53`)

---

## 1. Nguyên Nhân & Khắc Phục

- **Vấn đề Dot phát hiện:** Khi khách được mời 2 sự kiện A và B, nếu quản trị viên thu hồi liên kết `guest_events` của sự kiện A ngay trước bước đọc RSVP cuối trong `POST /api/v1/public/invitation/resolve`, truy vấn tái kiểm tra trước đó dùng `SELECT 1 AS ok ... LIMIT 1` vẫn thấy sự kiện B hợp lệ nên cho qua và trả nguyên danh sách `ctx.allowedPublishedEvents` cũ (gồm cả A và B cùng RSVP của A).
- **Khắc phục trong [`src/domain/invitations/service.ts`](../src/domain/invitations/service.ts) (`buildPublicInvitationDto`):**
  1. Đổi câu SQL kiểm quyền cuối (sau khi đọc `rsvps`) từ `SELECT 1 ... LIMIT 1` sang `SELECT DISTINCT ge.event_id` (đồng thời giữ nguyên đủ ràng buộc `revoked_at IS NULL`, live UTC `t.expires_at > 'now'`, `g.active = 1`, `w.status = 'published'`, `w.purged_at IS NULL`, `w.published_revision_id = ?`, live UTC `w.expires_at > 'now'`, và `json_each(pr.validated_content_json, '$.events')`).
  2. Xây dựng tập `finalAllowedEventIds` trực tiếp từ kết quả SQL cuối và lọc **cả `wedding.events` lẫn `guest.rsvps`** theo `finalAllowedEventIds`.
  3. Nếu `finalAllowedEvents.length === 0` (tất cả sự kiện bị thu hồi hoặc trạng thái không còn hợp lệ), trả về `null` để route trả `HTTP 404 INVITATION_NOT_FOUND` (0 byte PII).

---

## 2. Test Tái Hiện Mới (`tests/e2e/dot-review-round6-regressions.test.ts`)

1. **`R6 in-flight resolve omits revoked event A and its RSVP when admin removes guest_events(A) before final RSVP read`**:
   - Mời khách vào cả sự kiện A (`Tiệc Riêng A`) & sự kiện B (`Tiệc Chung B`), có sẵn RSVP cho cả A và B.
   - Chặn ngay trước câu `SELECT event_id, status, party_size, updated_at` để xóa `(guest_id, eventAId)` khỏi `guest_events`.
   - Xác minh: phản hồi `200`, `wedding.events` chỉ còn `[eventBId]`, `guest.rsvps` chỉ còn `[eventBId]`, toàn bộ raw body không chứa `eventAId`, `"Tiệc Riêng A"`, hay `"Sảnh Riêng A"`. — **PASS**
2. **`R6 in-flight resolve returns 404 with 0 PII when admin removes ALL guest_events (A and B) before final RSVP read`**:
   - Xóa cả A và B khỏi `guest_events` ngay trước bước đọc RSVP cuối.
   - Xác minh: phản hồi `404` và 0 byte PII khách / sự kiện. — **PASS**

---

## 3. Kết Quả Kiểm Thử Tuần Tự

- `npm run typecheck` (`tsc --noEmit`): **PASS** (0 lỗi)
- `npm test`: **PASS — 21/21 suites, 76/76 tests** (giữ nguyên toàn bộ 74/74 test cũ + 2/2 test mới)
- `npm test -- tests/e2e/dot-review-round6-regressions.test.ts`: **PASS — 2/2 tests**
- `npm run deploy:dry-run`: **PASS** (`Total Upload: 1017.26 KiB / gzip: 169.33 KiB`)

---

## 4. Lệnh Kiểm Thử Cho Dot

```bash
git fetch origin
git checkout fix/dot-review-d5e0647
npm run typecheck
npm test
npm test -- tests/e2e/dot-review-round6-regressions.test.ts
npm run deploy:dry-run
```
