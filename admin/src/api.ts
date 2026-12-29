import type {
  AdminUser,
  CsvCommitResponse,
  CsvPreviewResponse,
  DeliveryJobItem,
  DeliveryPreviewResponse,
  GuestsResponse,
  RsvpsResponse,
  WeddingDetailResponse,
  WeddingListItem,
  WishesResponse,
} from "./types";

const DEFAULT_API_BASE = "https://wedding-core-preview.wedding-core.workers.dev";

export function resolveApiBaseUrl(): string {
  const configured =
    typeof import.meta !== "undefined" &&
    (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_API_BASE_URL;
  return (configured || DEFAULT_API_BASE).replace(/\/+$/, "");
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;
  readonly isNetworkError: boolean;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
    isNetworkError = false,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.isNetworkError = isNetworkError;
  }
}

/**
 * Strictly in-memory session token container.
 * Never persists Bearer token to localStorage, sessionStorage, cookies, or console logs.
 */
class InMemorySessionStore {
  private token: string | null = null;
  private expiresAt: string | null = null;
  private onUnauthorized: (() => void) | null = null;

  setSession(token: string, expiresAt: string): void {
    this.token = token;
    this.expiresAt = expiresAt;
  }

  getToken(): string | null {
    return this.token;
  }

  getExpiresAt(): string | null {
    return this.expiresAt;
  }

  clear(): void {
    this.token = null;
    this.expiresAt = null;
  }

  setUnauthorizedHandler(cb: () => void): void {
    this.onUnauthorized = cb;
  }

  notifyUnauthorized(): void {
    this.clear();
    if (this.onUnauthorized) this.onUnauthorized();
  }
}

export const sessionStore = new InMemorySessionStore();

let apiBaseUrl = resolveApiBaseUrl();

export function getApiBaseUrl(): string {
  return apiBaseUrl;
}

export function setApiBaseUrl(url: string): void {
  apiBaseUrl = url.replace(/\/+$/, "");
}

async function apiRequest<T>(
  method: string,
  path: string,
  body?: unknown,
  opts?: { skipAuth?: boolean },
): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  const token = sessionStore.getToken();
  if (!opts?.skipAuth && token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${apiBaseUrl}${path}`, {
      method,
      headers,
      cache: "no-store",
      referrerPolicy: "no-referrer",
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch {
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "Không thể kết nối máy chủ Wedding Core API (lỗi mạng hoặc CORS). Vui lòng kiểm tra kết nối và thử lại.",
      undefined,
      true,
    );
  }

  const text = await res.text();
  let parsed: Record<string, unknown> | null = null;
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : null;
  } catch {
    parsed = null;
  }

  if (!res.ok) {
    const code = typeof parsed?.error === "string" ? parsed.error : `HTTP_${res.status}`;
    const message =
      typeof parsed?.message === "string" ? parsed.message : `Lỗi máy chủ (HTTP ${res.status})`;
    if (res.status === 401 && !opts?.skipAuth) {
      sessionStore.notifyUnauthorized();
    }
    throw new ApiError(res.status, code, message, parsed?.details);
  }

  return (parsed ?? {}) as T;
}

export async function sha256ShortHex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .slice(0, 12)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export const adminApi = {
  async health(): Promise<{ status: string; service: string; apiVersion: string }> {
    return apiRequest("GET", "/health", undefined, { skipAuth: true });
  },

  async login(email: string, password: string): Promise<{ user: AdminUser; expiresAt: string }> {
    const data = await apiRequest<{ token: string; expiresAt: string; user: AdminUser }>(
      "POST",
      "/api/v1/admin/auth/login",
      { email, password },
      { skipAuth: true },
    );
    sessionStore.setSession(data.token, data.expiresAt);
    return { user: data.user, expiresAt: data.expiresAt };
  },

  async me(): Promise<{ user: AdminUser }> {
    return apiRequest("GET", "/api/v1/admin/auth/me");
  },

  async logout(): Promise<void> {
    try {
      if (sessionStore.getToken()) {
        await apiRequest("POST", "/api/v1/admin/auth/logout");
      }
    } finally {
      sessionStore.clear();
    }
  },

  async listWeddings(): Promise<{ weddings: WeddingListItem[] }> {
    return apiRequest("GET", "/api/v1/admin/weddings");
  },

  async createWedding(payload: {
    slug: string;
    title: string;
    brideName: string;
    groomName: string;
    timezone: string;
    templateId: string;
    templateVersion: string;
    theme: { accent?: string; background?: string };
    draftContent: {
      brideParents?: string;
      groomParents?: string;
      story?: string;
      publicGuestbook?: boolean;
    };
    retentionDays: number;
  }): Promise<{ wedding: { id: string; slug: string; title: string } }> {
    return apiRequest("POST", "/api/v1/admin/weddings", payload);
  },

  async getWedding(weddingId: string): Promise<WeddingDetailResponse> {
    return apiRequest("GET", `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}`);
  },

  async patchWedding(
    weddingId: string,
    payload: {
      title?: string;
      brideName?: string;
      groomName?: string;
      timezone?: string;
      templateId?: string;
      templateVersion?: string;
      theme?: { accent?: string; background?: string };
      draftContent?: {
        brideParents?: string;
        groomParents?: string;
        story?: string;
        publicGuestbook?: boolean;
      };
      retentionDays?: number;
      status?: "draft" | "archived";
    },
  ): Promise<{ wedding: unknown }> {
    return apiRequest("PATCH", `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}`, payload);
  },

  async upsertEvent(
    weddingId: string,
    payload: {
      slug: string;
      side: "groom" | "bride" | "both";
      title: string;
      localDatetime: string;
      timezone: string;
      venue: string;
      address: string;
      mapsUrl?: string | null;
      lunarDateDisplay?: string | null;
      sortOrder: number;
    },
  ): Promise<{ event: unknown }> {
    return apiRequest(
      "POST",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/events`,
      payload,
    );
  },

  async upsertMedia(
    weddingId: string,
    payload: {
      objectKey: string;
      url: string;
      alt: string;
      sortOrder: number;
      visibility: "public" | "private";
    },
  ): Promise<{ media: unknown }> {
    return apiRequest(
      "POST",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/media`,
      payload,
    );
  },

  async previewWedding(
    weddingId: string,
  ): Promise<{ preview: Record<string, unknown>; weddingStatus: string }> {
    return apiRequest("GET", `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/preview`);
  },

  async publishWedding(weddingId: string): Promise<{
    revision: { id: string; revisionNumber: number; publishedAt: string };
    firstPublishedAt: string;
    expiresAt: string;
  }> {
    return apiRequest("POST", `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/publish`);
  },

  async updateExpiry(
    weddingId: string,
    payload: {
      extendDays?: number;
      expiresAt?: string;
      confirmShorten?: boolean;
      expectedVersion?: number;
    },
  ): Promise<{
    weddingId: string;
    oldExpiresAt: string;
    expiresAt: string;
    expiryVersion: number;
  }> {
    return apiRequest(
      "PATCH",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/expiry`,
      payload,
    );
  },

  async previewCsv(weddingId: string, csv: string): Promise<CsvPreviewResponse> {
    return apiRequest(
      "POST",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/import/preview`,
      { csv },
    );
  },

  async commitCsv(
    weddingId: string,
    payload: {
      csv: string;
      idempotencyKey: string;
      duplicateStrategy: "create_separate" | "overwrite_existing";
    },
  ): Promise<CsvCommitResponse> {
    return apiRequest(
      "POST",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/import/commit`,
      payload,
    );
  },

  async inviteAction(
    weddingId: string,
    payload:
      | { action: "issue"; guestId: string }
      | { action: "reissue"; guestId: string }
      | { action: "revoke"; inviteId: string }
      | { action: "reveal_link"; inviteId: string },
  ): Promise<{ invite?: { inviteId: string; inviteUrl: string; expiresAt?: string | null }; ok?: boolean }> {
    return apiRequest(
      "POST",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/invites`,
      payload,
    );
  },

  async listGuests(weddingId: string, page = 1, limit = 50): Promise<GuestsResponse> {
    return apiRequest(
      "GET",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/guests?page=${page}&limit=${limit}`,
    );
  },

  async listRsvps(weddingId: string, page = 1, limit = 50): Promise<RsvpsResponse> {
    return apiRequest(
      "GET",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/rsvps?page=${page}&limit=${limit}`,
    );
  },

  async listWishes(weddingId: string, page = 1, limit = 50): Promise<WishesResponse> {
    return apiRequest(
      "GET",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/wishes?page=${page}&limit=${limit}`,
    );
  },

  async previewDeliveries(
    weddingId: string,
    inviteIds: string[],
    messageTemplate?: string,
  ): Promise<DeliveryPreviewResponse> {
    return apiRequest(
      "POST",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/deliveries/preview`,
      {
        inviteIds,
        ...(messageTemplate && messageTemplate.trim() ? { messageTemplate: messageTemplate.trim() } : {}),
      },
    );
  },

  async markSharedManually(
    weddingId: string,
    payload: { inviteId: string; idempotencyKey: string; messagePreview: string },
  ): Promise<{ ok: boolean; status: string; idempotentReplay: boolean }> {
    return apiRequest(
      "POST",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/deliveries/mark-shared`,
      payload,
    );
  },

  async listDeliveries(
    weddingId: string,
  ): Promise<{ realDeliveryEnabled: boolean; jobs: DeliveryJobItem[] }> {
    return apiRequest("GET", `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/deliveries`);
  },

  async downloadCsvExport(
    weddingId: string,
    type: "guests" | "rsvps" | "wishes",
  ): Promise<{ blob: Blob; filename: string }> {
    const token = sessionStore.getToken();
    const headers: Record<string, string> = {};
    if (token) headers["Authorization"] = `Bearer ${token}`;

    let res: Response;
    try {
      res = await fetch(
        `${apiBaseUrl}/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/export?type=${type}`,
        {
          method: "GET",
          headers,
          cache: "no-store",
          referrerPolicy: "no-referrer",
        },
      );
    } catch {
      throw new ApiError(0, "NETWORK_ERROR", "Lỗi mạng khi tải file CSV.", undefined, true);
    }

    if (!res.ok) {
      if (res.status === 401) sessionStore.notifyUnauthorized();
      let msg = `Không thể xuất CSV (HTTP ${res.status})`;
      let code = `HTTP_${res.status}`;
      try {
        const j = (await res.json()) as { error?: string; message?: string };
        if (j.error) code = j.error;
        if (j.message) msg = j.message;
      } catch {}
      throw new ApiError(res.status, code, msg);
    }

    const blob = await res.blob();
    return { blob, filename: `wedding-${type}.csv` };
  },
};
