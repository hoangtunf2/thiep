# Báo Cáo Nghiệm Thu Gate C5 — Cloudflare Remote Preview (Dữ Liệu Giả)

- **Ngày thực hiện:** 29/12/2026
- **Repository chính duy nhất:** `https://github.com/hoangtunf2/thiep.git` (repo cũ `Hoang1632/thi-p` khóa push dự phòng)
- **Nhánh Gate C5:** `feat/c5-remote-preview` (tách từ bản Core local đã đạt `fix/dot-review-d5e0647` @ `ed0d51f`; **chưa merge `main`**, **chưa mở `wedding-templates` T0**)
- **Phạm vi dữ liệu:** **100% dữ liệu giả lập (synthetic dummy data)** — tuyệt đối không có dữ liệu khách thật.

---

## 1. Thông Tin Tài Nguyên Cloudflare Preview (Gói Miễn Phí)

| Hạng mục | Giá trị đã triển khai & xác minh |
|---|---|
| **Auth Profile (Wrangler)** | `wedding-new` (chỉ gắn riêng cho thư mục dự án; profile `default` cũ giữ nguyên) |
| **Cloudflare Account** | `hoangtunf2@gmail.com` — Account ID: `b121ca62de439f52e94e7f9f9d785a3d` (đã ghim cứng `account_id` trong `wrangler.jsonc` `env.preview`) |
| **Worker Name & URL** | `wedding-core-preview` — `https://wedding-core-preview.wedding-core.workers.dev` |
| **Worker Startup / Size** | `69 ms` startup / `Total Upload: 1017.26 KiB / gzip: 169.33 KiB` |
| **D1 Remote Database** | `wedding-core-preview-db` — UUID: `ce24ad89-5afb-4156-9100-a372b8a21e8c` (vùng `APAC`, phục vụ tại `HKG`) |
| **D1 Migrations Remote** | **5/5 migrations áp dụng thành công (`0001`–`0005` ✅)**, `migrations list --remote` xác nhận `No migrations to apply!` |
| **Cron Trigger** | `*/15 * * * *` (đã kích hoạt trên `wedding-core-preview`, tự chạy `runLifecycleCleanup` với `batchLimit: 10`) |
| **Secrets (Cloudflare `secret_text`)** | `SESSION_SECRET`, `TOKEN_ENCRYPTION_KEY`, `BOOTSTRAP_ADMIN_KEY` (tạo ngẫu nhiên 256-bit, upload ẩn, xóa ngay file tạm, 0 secret trong log/chat/git) |
| **Cờ an toàn môi trường** | `REAL_DELIVERY_ENABLED="false"`, `BOOTSTRAP_ALLOW_MULTIPLE="false"` (đã khóa vĩnh viễn sau lần bootstrap đầu), `RATE_LIMIT_PUBLIC_PER_MINUTE="60"`, không đổi DNS, không dùng R2/paid tier |

> **Lưu ý bảo mật URL Preview:** URL `https://wedding-core-preview.wedding-core.workers.dev` là URL công khai trên `workers.dev` (nếu cần chặn truy cập ngoài hoàn toàn có thể bật thêm Cloudflare Access). Tuy nhiên toàn bộ API quản trị đều bắt buộc Bearer session, `/admin/auth/bootstrap` đã tự khóa (`403`), `/smoke` có `X-Robots-Tag: noindex, nofollow` + `Cache-Control: no-store`, và link mời công khai yêu cầu opaque token 192-bit (token sai trả `404` với 0 PII).

---

## 2. Kết Quả 12/12 Bài Kiểm Thử E2E Remote (Dữ Liệu Giả — Verbatim)

Chạy bằng [`scripts/c5-remote-smoke.mjs`](../scripts/c5-remote-smoke.mjs) trực tiếp lên `https://wedding-core-preview.wedding-core.workers.dev`:

```text
[PASS] GET /health: HTTP 200, apiVersion=1
[PASS] Contract endpoints: openapi=200, schema=200, demo-fixture=200
[PASS] GET /smoke security headers & CORS guard: HTTP 200 (no-store, no-referrer, noindex, nosniff), evil CORS=403
[PASS] Admin bootstrap + auto-lock: 1st=201, 2nd=403 (BOOTSTRAP_ALLOW_MULTIPLE=false enforced)
[PASS] POST /api/v1/admin/auth/login: HTTP 200 (session token issued, redacted)
[PASS] Wedding create + publish + 15-day expiry: rev#1 published, TTL=360h (15 days)
[PASS] CSV preview & commit (5 synthetic guests): 5/5 guests & 192-bit opaque tokens issued
[PASS] POST /api/v1/public/invitation/resolve: HTTP 200, strict privacy headers verified, GET blocked
[PASS] Public /open, /rsvp, /wishes: open=200, rsvp=200, wish=201 (XSS stripped, private default)
[PASS] PATCH /expiry (+5d optimistic v1->v2): HTTP 200, guest link & RSVP preserved
[PASS] Share manual preview & disabled SMS guard: preview=200 (1 item), sms_disabled blocked (HTTP 403)
[PASS] Safe CSV export & invalid token 404: export?type=rsvps=200, bad token=404 (0 PII)

ALL 12/12 REMOTE C5 SYNTHETIC SMOKE CHECKS PASSED!
```

---

## 3. Kiểm Thử Hồi Quy Local Sau Khi Thêm `env.preview`

- `npm run typecheck`: **PASS** (0 lỗi TypeScript)
- `npm test`: **PASS — 21/21 suites, 76/76 tests** (giữ nguyên toàn bộ test Core local)
- `npm run deploy:dry-run`: **PASS** (`env.DB (wedding-core-local)`)
- `npm run deploy:preview:dry-run`: **PASS** (`env.DB (wedding-core-preview-db)`, `1017.26 KiB / gzip: 169.33 KiB`)

---

## 4. Điểm Dừng Hiện Tại

- **Đã xong Gate C5 Remote Preview (dữ liệu giả).**
- **Chưa merge vào `main`**, chưa dùng dữ liệu khách thật, chưa mở `wedding-templates` (T0). Chờ Dot nghiệm thu Gate C5 và Hoàng xác nhận bước tiếp theo.
