# Phản Hồi Review Vòng 5 & Bàn Giao Nghiệm Thu Vòng 6 Cho Dot (`c8946b4` → `bf359ae`)

- **Repository duy nhất (chính thức từ vòng này):** `https://github.com/hoangtunf2/thiep.git` (repo cũ `Hoang1632/thi-p` chỉ giữ đọc dự phòng, khóa push).
- **Nhánh bàn giao vòng 6:** `fix/dot-review-c8946b4` (tách từ `c8946b4`, **chưa merge vào `main`**, **chưa provision/deploy Cloudflare Remote Preview**, **chưa mở `wedding-templates` T0**).
- **Commit sửa lỗi & test:** `bf359ae4fa8af2d63f9c5511997deb99944938db` (`bf359ae`)
- **Phạm vi tuân thủ:** 100% Wedding Core local (Gates C0–C5). Không UI thương mại, không xuất ảnh, không template repo, không gửi SMS/Messenger thật, không dữ liệu khách thật.

---

## 1. Bảng Đối Chiếu Từng Lỗi Vòng 5 & Khắc Phục

| Nhóm lỗi Dot R5 | Nguyên nhân gốc | File / Hàm đã sửa | Cách khắc phục & Xác minh | Trạng thái |
|---|---|---|---|---|
| **P0-1a: In-flight `recordExplicitInvitationOpen` ghi `last_opened_at` sau deadline** | `UPDATE invitation_tokens SET last_opened_at = ?` chỉ kiểm tra `id/wedding_id/revoked_at`, không tái kiểm tra đồng hồ UTC SQLite `w.expires_at > 'now'` hay trạng thái `guests`/`weddings`/`publication_revisions` tại thời điểm commit SQL. | `src/domain/invitations/service.ts` (`recordExplicitInvitationOpen`) | Gắn `WHERE ... EXISTS (...)` trực tiếp vào câu `UPDATE invitation_tokens` kiểm tra `t.revoked_at IS NULL`, `t.expires_at > now`, `g.active = 1`, `w.status = 'published'`, `w.purged_at IS NULL`, `w.published_revision_id`, `w.expires_at > now` (live UTC SQLite), và `json_each(pr.validated_content_json, '$.events')`. Kiểm tra `meta.changes === 0` → trả `{ ok: false }`, không ghi `last_opened_at`. | **PASS** (`open after deadline true false false`) |
| **P0-1b: In-flight `POST /public/invitation/resolve` rò rỉ PII khách sau deadline** | `buildPublicInvitationDto` chỉ đọc `rsvps` sau khi `resolveActiveInvitationContext` chạy xong, không kiểm tra lại đồng hồ UTC/revocation trước khi trả JSON DTO. | `src/domain/invitations/service.ts` (`buildPublicInvitationDto`), `src/routes/public-invites.ts` | Đổi chữ ký `buildPublicInvitationDto` trả `PublicInvitationDto \| null`. Thực hiện câu SQL fail-closed cuối cùng **sau khi** đọc `rsvps` để tái xác minh `t.revoked_at IS NULL`, `t.expires_at > now`, `g.active = 1`, `w.status = 'published'`, `w.purged_at IS NULL`, `w.published_revision_id`, `w.expires_at > now` và event scope. Route trả `404 INVITATION_NOT_FOUND` (0 byte PII) nếu `null`. | **PASS** (`resolve after deadline true 404 false`) |
| **P0-1c: In-flight `PATCH /admin/weddings/:id` (và `events`, `media`, `reissue`) sửa thiệp đã hết hạn** | `PATCH /:id` chỉ chặn hết hạn ở nhánh JS trước khi gọi `UPDATE weddings ... WHERE id = ? AND purged_at IS NULL`, thiếu điều kiện live UTC `expires_at > now` trong SQL commit. Ngoài ra `updateWeddingSchema` dùng Zod 4 `.partial()` kế thừa `.default(...)` nên `{ status: "archived" }` bị chèn default field. | `src/routes/admin-weddings.ts` (`PATCH /:id`, `POST /:id/events`, `POST /:id/media`), `src/domain/invitations/service.ts` (`issueOrReissueGuestToken`), `src/security/validation.ts` (`updateWeddingSchema`) | Thêm điều kiện SQL live UTC `(expires_at IS NULL OR strftime(..., expires_at) > strftime(..., 'now'))` vào `UPDATE weddings` (trừ trường hợp **chỉ** truyền `status: "archived"`), vào `events`/`media`, và vào toàn bộ statement trong batch `issueOrReissueGuestToken`. Khi `meta.changes === 0`, không ghi audit và trả đúng `410 WEDDING_EXPIRED` / `410 WEDDING_PURGED`. Tách rõ `updateWeddingSchema` không chứa `.default(...)` để cấm lén sửa `title` khi gửi kèm `status: "archived"` và không ghi đè ngoài ý muốn các trường hiện có. | **PASS** (`patch after deadline true 410 Wedding r5-expire-patch`) |
| **P0-2: Stage 1 archive-retention purge chặn Stage 2 full 15-day expiry wipe** | Cả Stage 1 (xóa khách sau `retention_days`, giữ `title` + `publication_revisions`) và Stage 2 (xóa sạch toàn bộ dữ liệu thiệp sau `expires_at`) đều dùng chung một cột cờ `purged_at IS NULL`, nên thiệp đã qua Stage 1 bị Stage 2 bỏ qua vĩnh viễn. | `migrations/0005_staged_purge_tombstone.sql`, `src/db/types.ts`, `src/domain/weddings/service.ts`, `src/security/rate-limit.ts` | Thêm cột `full_purged_at TEXT` và partial index `idx_weddings_expiry_full_purge` trên `(full_purged_at, expires_at) WHERE full_purged_at IS NULL AND expires_at IS NOT NULL`. Tách hoàn toàn hai bộ điều kiện SQL: `ARCHIVE_PURGE_ELIGIBLE_SQL` (Stage 1 theo `purged_at IS NULL`) và `EXPIRY_FULL_PURGE_ELIGIBLE_SQL` (Stage 2 theo `full_purged_at IS NULL` — **độc lập với `purged_at`**). Stage 2 xóa nguyên tử toàn bộ bảng khách + `media_assets` + `publication_revisions` + `wedding_events`, đặt `published_revision_id = NULL`, `title/bride_name/groom_name = '[PURGED]'`, `purged_at = COALESCE(purged_at, now)`, `full_purged_at = now`. | **PASS** (`archive-first then expires [PURGED] false 0 0`) |
| **Ghi chú nguồn (PII trong tombstone `slug` & `audit_events`)** | `weddings.slug` và `audit_events` (`wedding.created`) trước đây giữ nguyên slug tên cô dâu–chú rể sau khi full purge. | `src/routes/admin-weddings.ts` (`POST /`), `src/security/rate-limit.ts` (Stage 2 batch) | `POST /admin/weddings` đổi `wedding.created` audit metadata thành `{ status: "draft" }` (không lưu `slug`). Trong Stage 2 full expiry wipe, `weddings.slug` được scrub thành `'purged-' + id`, và các dòng `audit_events` (`wedding.created`) cũ cũng được scrub thành `'{"purged":true}'` trong cùng batch nguyên tử. | **PASS** (đã có test hồi quy xác nhận 0 PII slug trong cả `weddings` và `audit_events`) |

---

## 2. Kết Quả Kiểm Thử Tuần Tự (Verbatim)

Toàn bộ lệnh sau đã chạy tuần tự từ sạch trên `fix/dot-review-c8946b4` (commit `bf359ae`):

1. **`npm ci`**: `added 92 packages, and audited 93 packages ... found 0 vulnerabilities` — **PASS**
2. **`npm run typecheck`** (`tsc --noEmit`): `0 errors` — **PASS**
3. **`npm run db:migrate:local -- -y`**:
   - Áp dụng thành công `0005_staged_purge_tombstone.sql` (3 lệnh SQL ✅) trên local D1, chạy lại idempotent `✅ No migrations to apply!` — **PASS**
4. **`npm test`**:
   ```text
   Test Files  20 passed (20)
        Tests  74 passed (74)
   ```
   Bao gồm:
   - Toàn bộ **64/64 test cũ** (18 suites, gồm `dot-review.test.ts` 5/5, `dot-review-round2.test.ts` 5/5, `dot-review-round3.test.ts` 3/3, `dot-review-round4.test.ts` 3/3, `wedding-expiry-15d.test.ts` 6/6) — **PASS**
   - **`tests/e2e/dot-review-round5.test.ts`** (copy nguyên văn 100% từ `origin/review/dot-c8946b4`, `MATCH_VERBATIM=True`) — **4/4 PASS**
   - **`tests/e2e/dot-review-round5-regressions.test.ts`** (6 test hồi quy bổ sung: Stage 1→Stage 2 + scrub slug/audit + idempotency, Expiry-before-Archive, Stage 2 batch failure rollback & retry, Concurrent extension vs cleanup, Mixed content+archive PATCH 410 vs pure archive 200, In-flight resolve token revocation 404/0 PII) — **6/6 PASS**
5. **`npm test -- tests/e2e/dot-review-round5.test.ts`**:
   ```text
   stdout | tests/e2e/dot-review-round5.test.ts > R5 in-flight public open cannot record a view after wedding deadline
   open after deadline true false false

   stdout | tests/e2e/dot-review-round5.test.ts > R5 in-flight public resolve cannot disclose guest after wedding deadline
   resolve after deadline true 404 false

   stdout | tests/e2e/dot-review-round5.test.ts > R5 in-flight admin PATCH cannot mutate expired wedding before cleanup
   patch after deadline true 410 Wedding r5-expire-patch

   stdout | tests/e2e/dot-review-round5.test.ts > R5 earlier archive-retention purge must not prevent full expiry cleanup
   archive-first then expires [PURGED] false 0 0

    ✓ tests/e2e/dot-review-round5.test.ts (4 tests) 3192ms
   Test Files  1 passed (1)
        Tests  4 passed (4)
   ```
6. **`npm run deploy:dry-run`**:
   ```text
   Total Upload: 1017.12 KiB / gzip: 169.31 KiB
   --dry-run: exiting now.
   ```
   (**PASS** — vẫn giữ `wrangler.jsonc` `triggers.crons = ["*/15 * * * *"]`, `BOOTSTRAP_ALLOW_MULTIPLE = "false"`, `REAL_DELIVERY_ENABLED = "false"`).

---

## 3. Ghi Chú Chính Sách Migration & Remote Gate (Giữ Rõ Ranh Giới)

- **Migration `0005_staged_purge_tombstone.sql`:** Cột `full_purged_at` mới mặc định `NULL`, an toàn khi áp dụng lên D1 mới (fresh preview) lẫn DB đã chạy qua `0001`–`0004`. Các thiệp cũ chưa hết hạn sẽ tự được Stage 2 quét dọn đủ khi tới hạn `expires_at` mà không bị `purged_at` chặn.
- **Chính sách R2 / Cron / D1 Time Travel (chưa thay đổi):**
  - Core V1 hiện chỉ lưu metadata `media_assets` trong D1 (chưa cấp phát R2 bucket). Khi gắn R2 thực tế sẽ cần job xóa object vật lý có trạng thái/retry riêng + signed URL có TTL ≤ `wedding.expires_at`.
  - Chưa chạy bất kỳ lệnh Cloudflare Remote nào; chờ Dot nghiệm thu vòng 6 và Hoàng xác nhận trước khi merge `main` hoặc mở bước C5 Remote Preview.

---

## 4. Lệnh Kiểm Thử Nhanh Cho Dot

```bash
git fetch origin
git checkout fix/dot-review-c8946b4
npm ci
npm run typecheck
npm run db:migrate:local -- -y
npm test
npm test -- tests/e2e/dot-review-round5.test.ts
npm run deploy:dry-run
```
