import { ApiError } from "./api";
import type { WeddingLifecycleState } from "./types";

export function esc(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
}

export function formatVnDatetime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

export function formatVnDateShort(iso: string | null | undefined): string {
  if (!iso) return "Chưa đặt";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
}

/**
 * Converts a UTC/offset ISO timestamp into `YYYY-MM-DDTHH:mm` in Vietnam time (UTC+7)
 * for native `<input type="datetime-local">`.
 */
export function isoToVnDatetimeLocal(iso: string | null | undefined): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return "";
  const vn = new Date(ms + 7 * 3600 * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${vn.getUTCFullYear()}-${pad(vn.getUTCMonth() + 1)}-${pad(vn.getUTCDate())}T${pad(vn.getUTCHours())}:${pad(vn.getUTCMinutes())}`;
}

/**
 * Converts `<input type="datetime-local">` value (`YYYY-MM-DDTHH:mm`) in Vietnam time
 * into strict ISO-8601 with explicit `+07:00` offset expected by Core API.
 */
export function vnDatetimeLocalToIso(localVal: string): string {
  const trimmed = localVal.trim();
  if (!trimmed) return "";
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}:00+07:00`;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}+07:00`;
  }
  return trimmed;
}

export function formatRoleVi(role: string): string {
  switch (role) {
    case "studio_admin":
      return "Quản trị viên";
    case "studio_editor":
      return "Biên tập viên";
    case "couple_viewer":
      return "Chỉ xem";
    case "owner":
      return "Chủ sở hữu";
    case "editor":
      return "Biên tập";
    case "viewer":
      return "Chỉ xem";
    default:
      return role;
  }
}

export function formatRemaining(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return "Chưa tính hạn (Nháp)";
  if (seconds <= 0) return "Đã hết hạn";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `Còn ${days} ngày ${hours} giờ`;
  if (hours > 0) return `Còn ${hours} giờ ${mins} phút`;
  return `Còn ${Math.max(1, mins)} phút`;
}

export function lifecycleBadge(state: WeddingLifecycleState): { label: string; cls: string } {
  switch (state) {
    case "draft":
      return { label: "Bản nháp", cls: "badge-draft" };
    case "active":
      return { label: "Đang hoạt động", cls: "badge-active" };
    case "expiring_soon":
      return { label: "Sắp hết hạn", cls: "badge-warn" };
    case "expired_pending_cleanup":
      return { label: "Hết hạn (chờ Cron dọn)", cls: "badge-danger" };
    case "archived":
      return { label: "Đã lưu trữ", cls: "badge-muted" };
    case "purged":
      return { label: "Đã dọn [PURGED]", cls: "badge-purged" };
  }
}

export function isWeddingLockedForEdit(state: WeddingLifecycleState): boolean {
  return state === "expired_pending_cleanup" || state === "purged";
}

export function isExampleTemplateUrl(url: string): boolean {
  return url.includes("example.workers.dev") || url.includes("example.com");
}

const ALLOWED_GOOGLE_MAPS_HOSTS = new Set([
  "maps.google.com",
  "www.google.com",
  "google.com",
  "maps.app.goo.gl",
  "goo.gl",
]);

/**
 * Validates that a custom URL is an official Google Maps http(s) URL (never arbitrary third-party host).
 */
export function isValidGoogleMapsUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return false;
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_GOOGLE_MAPS_HOSTS.has(host)) return false;
    if (host === "www.google.com" || host === "google.com" || host === "goo.gl") {
      return parsed.pathname.startsWith("/maps");
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Builds a safe external Google Maps DIRECTIONS URL (zero map embeds / zero API key).
 * Uses custom mapsUrl ONLY if it passes strict official Google Maps hostname verification;
 * otherwise builds the standard Google Maps directions URL with `destination`.
 */
export function buildGoogleMapsUrl(
  mapsUrl: string | null | undefined,
  venue: string,
  address?: string | null,
): string | null {
  if (mapsUrl && isValidGoogleMapsUrl(mapsUrl)) {
    return new URL(mapsUrl).toString();
  }
  const destination = [venue, address].filter((s) => Boolean(s && s.trim())).join(", ").trim();
  if (!destination) return null;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}

export function formatApiErrorVi(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.isNetworkError) {
      return "Lỗi mạng: Không thể kết nối tới Wedding Core API. Kiểm tra mạng hoặc cấu hình CORS rồi thử lại.";
    }
    switch (err.status) {
      case 401:
        return "Phiên đăng nhập đã hết hạn hoặc không hợp lệ (HTTP 401). Vui lòng đăng nhập lại.";
      case 403:
        return `Không đủ quyền truy cập tài nguyên này (HTTP 403 — ${err.code}).`;
      case 409:
        if (err.code === "EXPIRY_VERSION_CONFLICT") {
          return "Xung đột phiên bản thời hạn (HTTP 409): Dữ liệu vừa được thay đổi ở nơi khác. Hãy tải lại rồi thao tác lại.";
        }
        return `Xung đột dữ liệu (HTTP 409 — ${err.code}): ${err.message}`;
      case 410:
        if (err.code === "WEDDING_PURGED") {
          return "Thiệp đã bị dọn vĩnh viễn [PURGED] (HTTP 410) — không thể chỉnh sửa, gia hạn hay mở lại.";
        }
        return "Thiệp đã hết hạn sử dụng (HTTP 410 WEDDING_EXPIRED) — mọi thao tác chỉnh sửa và gia hạn đều bị khóa.";
      case 429:
        return "Bạn đang thao tác quá nhanh (HTTP 429 Rate Limit). Vui lòng chờ một lát rồi thử lại.";
      default:
        return `${err.message} (HTTP ${err.status})`;
    }
  }
  return err instanceof Error ? err.message : "Đã xảy ra lỗi không xác định.";
}
