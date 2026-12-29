# Báo Cáo Nghiệm Thu Hoàn Thiện Gate C5 — Cloudflare Remote Preview (Dữ Liệu Giả)

- **Ngày thực hiện:** 29/12/2026
- **Repository chính duy nhất:** `https://github.com/hoangtunf2/thiep.git` (repo cũ `Hoang1632/thi-p` khóa push dự phòng)
- **Nhánh Gate C5:** `feat/c5-remote-preview` (tách từ bản Core local đã đạt `ed0d51f`; **chưa merge `main`**, **chưa dùng dữ liệu thật**, **chưa mua dịch vụ hoặc triển khai UI/template T0**)
- **Worker Preview URL:** `https://wedding-core-preview.wedding-core.workers.dev`
- **Cloudflare Account / Profile:** `hoangtunf2@gmail.com` — Account ID `b121ca62de439f52e94e7f9f9d785a3d` (ghim cứng trong `wrangler.jsonc` `env.preview`, profile riêng `wedding-new`, gói miễn phí)
- **D1 Remote Database:** `wedding-core-preview-db` (`ce24ad89-5afb-4156-9100-a372b8a21e8c`, vùng `APAC / HKG`, đủ 5/5 migration `0001`–`0005` ✅)

> **Ghi chú bắt buộc về `PUBLIC_INVITE_ORIGIN`:** Biến môi trường `PUBLIC_INVITE_ORIGIN` hiện vẫn là hostname ví dụ `https://wedding-templates.example.workers.dev` — **chưa có web khách mời thương mại (Gate T0 chưa triển khai)**. Trang `/smoke` chỉ là công cụ test API kỹ thuật, không phải giao diện quản trị hay thiệp mời thương mại.

---

## 1. Kiểm Chứng Thực Tế Hai Thiệp Giả A/B & Đúng Hạn Trước Cron

Tạo qua API thực tế trên remote preview (100% dữ liệu giả, không sửa SQL tay):
- **Thiệp A** (`wed_aaf48f00-c7db-4d65-970c-1272388b3742`, slug gốc `c5-cron-a-1f37ac`): thuộc Tenant A, đặt hạn ngắn qua `PATCH /expiry` (`confirmShorten: true`) ở **`2026-12-29T16:06:25.000Z`** (khi đồng hồ Cloudflare UTC là `16:05:30.000Z`).
- **Thiệp B** (`wed_412429a8-8992-468e-90ba-fa4784599f13`, slug `c5-cron-b-6b2d3a`): thuộc Tenant B, gia hạn `+10 ngày` trước hạn lên **`2027-01-23T16:05:27.317Z`**, giữ nguyên link/token cũ.

Kiểm chứng tại mốc **`2026-12-29T16:06:32.000Z` UTC** (sau hạn A 7 giây, **trước khi Cron chạy**):
- **Thiệp A (đã quá hạn):**
  - `POST /api/v1/public/invitation/resolve` → **`HTTP 404`** (0 byte PII)
  - `POST /api/v1/public/invitation/open` → **`HTTP 404`**
  - `POST /api/v1/public/rsvp` → **`HTTP 404`**
  - `POST /api/v1/public/wishes` → **`HTTP 404`**
  - `PATCH /api/v1/admin/weddings/:id/expiry` (gia hạn muộn) → **`HTTP 410 WEDDING_EXPIRED`**
- **Thiệp B (đã gia hạn, dùng lại token cũ):**
  - `POST /api/v1/public/invitation/resolve` → **`HTTP 200`**
  - `POST /api/v1/public/invitation/open` → **`HTTP 200`**
  - `POST /api/v1/public/rsvp` → **`HTTP 200`**
  - `POST /api/v1/public/wishes` → **`HTTP 201`**

---

## 2. Bằng Chứng Cron Thật Của Cloudflare (`*/15 * * * *`, Không Gọi Thủ Công)

Lắng nghe trực tiếp bằng `npx wrangler tail --env preview --format json` cho đến khi Cloudflare tự kích hoạt mốc `:15` UTC:

- **Scheduled Timestamp UTC:** `2026-12-29T16:15:01.000Z` (`scheduledTime: 1798560901000`)
- **Log Timestamp UTC:** `2026-12-29T16:15:02.308Z` (`timestamp: 1798560902308`)
- **Hiệu năng thực tế gói miễn phí:** `outcome: "ok"`, **`cpuTime: 5 ms`** (dưới ngưỡng 10 ms Free Tier), `wallTime: 929 ms`, `exceptions: []`
- **Log nguyên văn từ Cloudflare Tail:**
```json
{
  "scriptName": "wedding-core-preview",
  "outcome": "ok",
  "cpuTime": 5,
  "wallTime": 929,
  "event": {
    "cron": "*/15 * * * *",
    "scheduledTime": 1798560901000
  },
  "logs": [
    {
      "level": "log",
      "timestamp": 1798560902308,
      "message": [
        "{\"message\":\"scheduled_lifecycle_cleanup_completed\",\"cron\":\"*/15 * * * *\",\"deletedBuckets\":6,\"deletedSessions\":0,\"purgedArchivedWeddings\":0,\"purgedExpiredWeddings\":1}"
      ]
    }
  ]
}
```

### Bảng Đối Chiếu Số Hàng D1 Remote TRƯỚC và SAU Lần Chạy Cron Thật

| Trường / Bảng D1 | Thiệp A — TRƯỚC Cron (`16:07Z`) | Thiệp A — SAU Cron (`16:15:01Z`) | Thiệp B — TRƯỚC Cron (`16:07Z`) | Thiệp B — SAU Cron (`16:15Z`) |
|---|---|---|---|---|
| `status` | `published` | `archived` | `published` | `published` |
| `slug` | `c5-cron-a-1f37ac` | `purged-wedaaf48f00-c7db-4d65-970c-1272388b3742` | `c5-cron-b-6b2d3a` | `c5-cron-b-6b2d3a` |
| `title` / `bride_name` / `groom_name` | `Thiệp Cưới Giả A` / `Cô Dâu A` / `Chú Rể A` | `[PURGED]` / `[PURGED]` / `[PURGED]` | `Thiệp Cưới Giả B` / `Cô Dâu B` / `Chú Rể B` | **Giữ nguyên** |
| `purged_at` | `null` | `2026-12-29T16:15:01.387Z` | `null` | `null` |
| `full_purged_at` | `null` | **`2026-12-29T16:15:01.387Z`** | `null` | `null` |
| `published_revision_id` | `rev_700eb78b-...` | `null` | `rev_d6df1258-...` | `rev_d6df1258-...` |
| `guests` / `invitation_tokens` | `2` / `2` | **`0` / `0`** | `2` / `2` | **`2` / `2`** |
| `rsvps` / `wishes` | `1` / `1` | **`0` / `0`** | `1` / `2` | **`1` / `2`** |
| `wedding_events` / `publication_revisions` / `media_assets` | `1` / `1` / `1` | **`0` / `0` / `0`** | `1` / `1` / `1` | **`1` / `1` / `1`** |
| `guest_events` / `guest_import_items` | `2` / `2` | **`0` / `0`** | `2` / `2` | **`2` / `2`** |
| `audit_events` (`wedding.created`) | `{"status":"draft"}` | `{"purged":true}` | `{"status":"draft"}` | `{"status":"draft"}` |

### Kiểm Chứng API Hậu-Cron (`--post-cron`)
- **Thiệp A sau Cron:** `GET /admin/weddings/:A` trả `title="[PURGED]"`, `fullPurgedAt="2026-12-29T16:15:01.387Z"`, `lifecycleState="purged"`, `events=0, revisions=0, media=0`; `PATCH` bị chặn **`410 WEDDING_PURGED`**; `POST /public/invitation/resolve` (token cũ) trả **`404`** (0 PII).
- **Thiệp B sau Cron:** `GET /admin/weddings/:B` giữ nguyên `fullPurgedAt=null`, `events=1, revisions=1, media=1`; **`POST /public/invitation/resolve` bằng token cũ vẫn trả `HTTP 200`** kèm đủ RSVP.

---

## 3. Phân Quyền Nhiều Tenant & Cách Đăng Nhập Quản Trị Thử Nghiệm An Toàn

- **Hai tài khoản studio/tenant độc lập trên preview:**
  - Tenant A: `studio-tenant-a@example.invalid` (khởi tạo qua `/bootstrap` `201`; lần gọi `/bootstrap` thứ 2 bị chặn `403 BOOTSTRAP_DISABLED`).
  - Tenant B: `studio-tenant-b@example.invalid` (tạo hợp lệ qua endpoint quản trị có xác thực `POST /api/v1/admin/auth/users` → `201`).
- **Kiểm tra chặn truy cập chéo trên remote (13/13 tình huống trả `HTTP 403 FORBIDDEN`):**
  - Tenant A → Wedding B: `GET /weddings/:B`, `PATCH /weddings/:B`, `POST /:B/events`, `GET /:B/guests`, `PATCH /:B/expiry`, `GET /:B/export?type=rsvps`, `POST /:B/deliveries/preview`, `POST /auth/cleanup { weddingId: B }` — **8/8 bị từ chối `403`**.
  - Tenant B → Wedding A: `GET /weddings/:A`, `PATCH /weddings/:A`, `GET /:A/guests`, `PATCH /:A/expiry`, `GET /:A/export?type=rsvps` — **5/5 bị từ chối `403`**.
  - Danh sách `GET /api/v1/admin/weddings` lọc đúng phạm vi từng tenant (Tenant A không thấy B, Tenant B không thấy A).
- **Cách đăng nhập quản trị thử nghiệm an toàn (khắc phục lỗi quên mật khẩu ngẫu nhiên):**
  - Script [`scripts/c5-remote-verify-phase2.mjs`](../scripts/c5-remote-verify-phase2.mjs) đọc thông tin đăng nhập thử nghiệm từ file local đã nằm trong `.gitignore` (`.env.preview.local`, khớp rule `.env.*` của `.gitignore`) hoặc biến môi trường cục bộ; **không bao giờ in mật khẩu/token ra stdout, log, chat hay commit lên GitHub**.
  - Đã kiểm chứng đăng nhập lặp lại thành công (`POST /api/v1/admin/auth/login` → `200`, `GET /api/v1/admin/auth/me` → `200`) cho **cả hai tài khoản Tenant A và Tenant B** ở cả giai đoạn trước và sau Cron (khi `/bootstrap` đã khóa vĩnh viễn).

---

## 4. Tổng Hợp Kiểm Thử & Điểm Dừng

- **Smoke 12/12 remote cơ bản:** PASS (xem vòng đầu C5).
- **Phase 2 remote (2 tenant độc lập + 13/13 cross-tenant 403 + A/B đúng hạn + Cron thật `16:15:01Z` + hậu-Cron):** **PASS 100%**.
- **Local regression:** `npm run typecheck` PASS, `npm test` PASS (**21/21 suites, 76/76 tests**), `deploy:dry-run` & `deploy:preview:dry-run` PASS.
- **Ràng buộc an toàn:** Chưa merge `main`, chưa dùng dữ liệu khách thật, chưa mua dịch vụ trả phí, chưa triển khai UI/template thương mại (`T0`), repo cũ `Hoang1632/thi-p` không thay đổi.
