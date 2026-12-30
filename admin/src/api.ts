import type {
  AdminUser,
  CsvCommitResponse,
  CsvPreviewResponse,
  DeliveryJobItem,
  DeliveryPreviewResponse,
  GuestsResponse,
  RsvpsResponse,
  StudioRole,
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
  readonly isAborted: boolean;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
    isNetworkError = false,
    isAborted = false,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
    this.isNetworkError = isNetworkError;
    this.isAborted = isAborted;
  }
}

/**
 * Strictly in-memory session token container with monotonic sessionGeneration.
 * - Never persists Bearer token to localStorage, sessionStorage, cookies, or console logs.
 * - Monotonic generation prevents a stale 401 from an older session from wiping a newer session.
 */
class InMemorySessionStore {
  private token: string | null = null;
  private expiresAt: string | null = null;
  private generation = 0;
  private onUnauthorized: (() => void) | null = null;

  setSession(token: string, expiresAt: string): number {
    this.generation += 1;
    this.token = token;
    this.expiresAt = expiresAt;
    return this.generation;
  }

  getToken(): string | null {
    return this.token;
  }

  getExpiresAt(): string | null {
    return this.expiresAt;
  }

  getGeneration(): number {
    return this.generation;
  }

  clear(): number {
    this.generation += 1;
    this.token = null;
    this.expiresAt = null;
    return this.generation;
  }

  setUnauthorizedHandler(cb: () => void): void {
    this.onUnauthorized = cb;
  }

  notifyUnauthorized(requestGeneration: number): boolean {
    // Ignore stale 401 from a previous session or already-logged-out state
    if (requestGeneration !== this.generation || this.token === null) {
      return false;
    }
    this.clear();
    if (this.onUnauthorized) this.onUnauthorized();
    return true;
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
  opts?: {
    skipAuth?: boolean;
    signal?: AbortSignal;
    explicitToken?: string;
    expectedSessionGen?: number;
  },
): Promise<T> {
  const currentGen = sessionStore.getGeneration();
  if (
    opts?.expectedSessionGen !== undefined &&
    opts.expectedSessionGen !== currentGen
  ) {
    throw new ApiError(
      0,
      "ABORTED",
      "Phiên làm việc đã thay đổi trước khi gửi yêu cầu.",
      undefined,
      false,
      true,
    );
  }
  const reqGeneration = currentGen;
  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  const token = opts?.explicitToken ?? (opts?.skipAuth ? null : sessionStore.getToken());
  if (!opts?.skipAuth && !opts?.explicitToken && !token) {
    throw new ApiError(
      0,
      "ABORTED",
      "Phiên đã kết thúc trước khi gửi yêu cầu.",
      undefined,
      false,
      true,
    );
  }
  if (token) {
    headers["Authorization"] = `Bearer ${token}`;
  }

  let res: Response;
  try {
    res = await fetch(`${apiBaseUrl}${path}`, {
      method,
      headers,
      cache: "no-store",
      referrerPolicy: "no-referrer",
      signal: opts?.signal,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
  } catch (err) {
    if (opts?.signal?.aborted || (err instanceof DOMException && err.name === "AbortError")) {
      throw new ApiError(0, "ABORTED", "Yêu cầu đã bị hủy do chuyển ngữ cảnh.", undefined, false, true);
    }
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
    if (res.status === 401 && !opts?.skipAuth && !opts?.explicitToken) {
      sessionStore.notifyUnauthorized(reqGeneration);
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
  async health(signal?: AbortSignal): Promise<{ status: string; service: string; apiVersion: string }> {
    return apiRequest("GET", "/health", undefined, { skipAuth: true, signal });
  },

  async login(
    email: string,
    password: string,
  ): Promise<{ user: AdminUser; expiresAt: string; sessionGeneration: number }> {
    const data = await apiRequest<{ token: string; expiresAt: string; user: AdminUser }>(
      "POST",
      "/api/v1/admin/auth/login",
      { email, password },
      { skipAuth: true },
    );
    const sessionGeneration = sessionStore.setSession(data.token, data.expiresAt);
    return { user: data.user, expiresAt: data.expiresAt, sessionGeneration };
  },

  async me(signal?: AbortSignal): Promise<{ user: AdminUser }> {
    return apiRequest("GET", "/api/v1/admin/auth/me", undefined, { signal });
  },

  async createStudioUser(payload: {
    email: string;
    displayName: string;
    password: string;
    role: StudioRole;
  }): Promise<{ user: AdminUser }> {
    return apiRequest("POST", "/api/v1/admin/auth/users", payload);
  },

  /**
   * Immediately clears in-memory session state (incrementing generation) BEFORE best-effort
   * remote revocation so logout ALWAYS succeeds cleanly even if the network fails.
   */
  async logout(): Promise<{ remoteRevoked: boolean }> {
    const outgoingToken = sessionStore.getToken();
    sessionStore.clear();
    if (!outgoingToken) return { remoteRevoked: true };
    try {
      await apiRequest("POST", "/api/v1/admin/auth/logout", undefined, {
        explicitToken: outgoingToken,
      });
      return { remoteRevoked: true };
    } catch {
      return { remoteRevoked: false };
    }
  },

  async listWeddings(signal?: AbortSignal): Promise<{ weddings: WeddingListItem[] }> {
    return apiRequest("GET", "/api/v1/admin/weddings", undefined, { signal });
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

  async getWedding(weddingId: string, signal?: AbortSignal): Promise<WeddingDetailResponse> {
    return apiRequest("GET", `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}`, undefined, {
      signal,
    });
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
      theme?: Record<string, unknown>;
      draftContent?: {
        brideParents?: string;
        groomParents?: string;
        story?: string;
        publicGuestbook?: boolean;
      };
      retentionDays?: number;
      status?: "draft" | "archived";
    },
    opts?: { expectedSessionGen?: number; signal?: AbortSignal },
  ): Promise<{ wedding: unknown }> {
    return apiRequest(
      "PATCH",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}`,
      payload,
      { expectedSessionGen: opts?.expectedSessionGen, signal: opts?.signal },
    );
  },

  async addMedia(
    weddingId: string,
    payload: {
      objectKey: string;
      url: string;
      alt: string;
      width?: number;
      height?: number;
      sortOrder?: number;
      visibility?: "public" | "private";
    },
    opts?: { expectedSessionGen?: number; signal?: AbortSignal },
  ): Promise<{ media: { id: string; url: string; alt: string } }> {
    return apiRequest(
      "POST",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/media`,
      payload,
      { expectedSessionGen: opts?.expectedSessionGen, signal: opts?.signal },
    );
  },

  async uploadMediaFile(
    weddingId: string,
    file: File,
    alt: string,
    opts?: { expectedSessionGen?: number; signal?: AbortSignal },
  ): Promise<{ media: { id: string; url: string; alt: string }; contentType: string; byteSize: number }> {
    const boundGen = opts?.expectedSessionGen ?? sessionStore.getGeneration();
    if (boundGen !== sessionStore.getGeneration()) {
      throw new ApiError(0, "ABORTED", "Đã hủy tải ảnh do đổi phiên đăng nhập.", undefined, false, true);
    }
    const token = sessionStore.getToken();
    if (!token) {
      throw new ApiError(401, "UNAUTHORIZED", "Chưa đăng nhập.");
    }
    const form = new FormData();
    form.append("file", file);
    form.append("alt", alt);

    let res: Response;
    try {
      res = await fetch(
        `${getApiBaseUrl()}/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/media/upload`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: form,
          signal: opts?.signal,
        },
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw new ApiError(0, "ABORTED", "Yêu cầu tải ảnh đã hủy.", undefined, false, true);
      }
      throw new ApiError(0, "NETWORK_ERROR", "Lỗi kết nối khi tải ảnh.", undefined, true);
    }

    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      throw new ApiError(
        res.status,
        typeof data?.error === "string" ? data.error : `HTTP_${res.status}`,
        typeof data?.message === "string" ? data.message : `Lỗi tải ảnh (HTTP ${res.status})`,
        data?.details,
      );
    }
    return data as { media: { id: string; url: string; alt: string }; contentType: string; byteSize: number };
  },

  async uploadAudioFile(
    weddingId: string,
    file: File,
    opts?: { expectedSessionGen?: number; signal?: AbortSignal },
  ): Promise<{ media: { id: string; url: string; alt: string }; contentType: string; byteSize: number }> {
    const boundGen = opts?.expectedSessionGen ?? sessionStore.getGeneration();
    if (boundGen !== sessionStore.getGeneration()) {
      throw new ApiError(0, "ABORTED", "Đã hủy tải nhạc do đổi phiên đăng nhập.", undefined, false, true);
    }
    const token = sessionStore.getToken();
    if (!token) {
      throw new ApiError(401, "UNAUTHORIZED", "Chưa đăng nhập.");
    }
    const form = new FormData();
    form.append("file", file);

    let res: Response;
    try {
      res = await fetch(
        `${getApiBaseUrl()}/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/audio/upload`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: form,
          signal: opts?.signal,
        },
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw new ApiError(0, "ABORTED", "Yêu cầu tải nhạc đã hủy.", undefined, false, true);
      }
      throw new ApiError(0, "NETWORK_ERROR", "Lỗi kết nối khi tải nhạc.", undefined, true);
    }

    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (!res.ok) {
      throw new ApiError(
        res.status,
        typeof data?.error === "string" ? data.error : `HTTP_${res.status}`,
        typeof data?.message === "string" ? data.message : `Lỗi tải nhạc (HTTP ${res.status})`,
        data?.details,
      );
    }
    return data as { media: { id: string; url: string; alt: string }; contentType: string; byteSize: number };
  },

  async fetchAdminMediaBlob(
    weddingId: string,
    mediaId: string,
    opts?: { expectedSessionGen?: number; signal?: AbortSignal },
  ): Promise<Blob> {
    const boundGen = opts?.expectedSessionGen ?? sessionStore.getGeneration();
    if (boundGen !== sessionStore.getGeneration()) {
      throw new ApiError(0, "ABORTED", "Đã hủy tải ảnh xem trước.", undefined, false, true);
    }
    const token = sessionStore.getToken();
    if (!token) {
      throw new ApiError(401, "UNAUTHORIZED", "Chưa đăng nhập.");
    }
    let res: Response;
    try {
      res = await fetch(
        `${getApiBaseUrl()}/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/media/${encodeURIComponent(mediaId)}/blob`,
        {
          method: "GET",
          headers: { Authorization: `Bearer ${token}` },
          signal: opts?.signal,
        },
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw new ApiError(0, "ABORTED", "Đã hủy tải ảnh xem trước.", undefined, false, true);
      }
      throw new ApiError(0, "NETWORK_ERROR", "Lỗi mạng khi tải ảnh xem trước.", undefined, true);
    }
    if (!res.ok) {
      throw new ApiError(res.status, `HTTP_${res.status}`, `Không tải được ảnh xem trước (HTTP ${res.status})`);
    }
    return await res.blob();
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

  async previewWedding(
    weddingId: string,
    signal?: AbortSignal,
  ): Promise<{ preview: Record<string, unknown>; weddingStatus: string }> {
    return apiRequest(
      "GET",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/preview`,
      undefined,
      { signal },
    );
  },

  async publishWedding(
    weddingId: string,
    opts?: { expectedSessionGen?: number; signal?: AbortSignal },
  ): Promise<{
    revision: { id: string; revisionNumber: number; publishedAt: string };
    firstPublishedAt: string;
    expiresAt: string;
  }> {
    return apiRequest(
      "POST",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/publish`,
      undefined,
      { expectedSessionGen: opts?.expectedSessionGen, signal: opts?.signal },
    );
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

  async previewCsv(
    weddingId: string,
    csv: string,
    opts?: { expectedSessionGen?: number; signal?: AbortSignal },
  ): Promise<CsvPreviewResponse> {
    return apiRequest(
      "POST",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/import/preview`,
      { csv },
      opts,
    );
  },

  async commitCsv(
    weddingId: string,
    payload: {
      csv: string;
      idempotencyKey: string;
      duplicateStrategy: "create_separate" | "overwrite_existing";
    },
    opts?: { expectedSessionGen?: number; signal?: AbortSignal },
  ): Promise<CsvCommitResponse> {
    return apiRequest(
      "POST",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/import/commit`,
      payload,
      opts,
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

  async listGuests(
    weddingId: string,
    page = 1,
    limit = 50,
    signal?: AbortSignal,
    expectedSessionGen?: number,
  ): Promise<GuestsResponse> {
    return apiRequest(
      "GET",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/guests?page=${page}&limit=${limit}`,
      undefined,
      { signal, expectedSessionGen },
    );
  },

  /**
   * Paginate across ALL guest pages (limit=100 per page) to collect all active inviteIds
   * without silently truncating at 50 guests. Stops immediately before the next page if
   * sessionGeneration changes, AbortSignal fires, or shouldAbort() returns true.
   */
  async listAllActiveInviteIds(
    weddingId: string,
    opts?: { signal?: AbortSignal; expectedSessionGen?: number; shouldAbort?: () => boolean },
  ): Promise<{ inviteIds: string[]; totalGuests: number }> {
    const boundGen = opts?.expectedSessionGen ?? sessionStore.getGeneration();
    const checkCancelled = () => {
      if (
        boundGen !== sessionStore.getGeneration() ||
        opts?.signal?.aborted ||
        opts?.shouldAbort?.()
      ) {
        throw new ApiError(0, "ABORTED", "Đã hủy tải danh sách khách do đổi ngữ cảnh.", undefined, false, true);
      }
    };

    const inviteIds: string[] = [];
    let page = 1;
    let totalGuests = 0;
    while (true) {
      checkCancelled();
      const res = await this.listGuests(weddingId, page, 100, opts?.signal, boundGen);
      checkCancelled();
      totalGuests = res.total;
      for (const g of res.guests) {
        if (g.activeInviteId) inviteIds.push(g.activeInviteId);
      }
      if (page * res.limit >= res.total || res.guests.length === 0) break;
      page += 1;
      if (page > 50) break; // safety cap (5,000 guests)
    }
    return { inviteIds, totalGuests };
  },

  async listRsvps(
    weddingId: string,
    page = 1,
    limit = 50,
    signal?: AbortSignal,
  ): Promise<RsvpsResponse> {
    return apiRequest(
      "GET",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/rsvps?page=${page}&limit=${limit}`,
      undefined,
      { signal },
    );
  },

  async listWishes(
    weddingId: string,
    page = 1,
    limit = 50,
    signal?: AbortSignal,
  ): Promise<WishesResponse> {
    return apiRequest(
      "GET",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/wishes?page=${page}&limit=${limit}`,
      undefined,
      { signal },
    );
  },

  /**
   * Batches >50 inviteIds into sequential chunks of 50 (matching Core API's 50-item max per call)
   * so bulk share previews cover 51+ guests cleanly without silent truncation.
   * Stops immediately before the next chunk if sessionGeneration changes or context switches.
   */
  async previewDeliveries(
    weddingId: string,
    inviteIds: string[],
    messageTemplate?: string,
    opts?: { signal?: AbortSignal; expectedSessionGen?: number; shouldAbort?: () => boolean },
  ): Promise<DeliveryPreviewResponse> {
    const boundGen = opts?.expectedSessionGen ?? sessionStore.getGeneration();
    const checkCancelled = () => {
      if (
        boundGen !== sessionStore.getGeneration() ||
        opts?.signal?.aborted ||
        opts?.shouldAbort?.()
      ) {
        throw new ApiError(0, "ABORTED", "Đã hủy tạo lời mời hàng loạt do đổi ngữ cảnh.", undefined, false, true);
      }
    };

    const allPreviews: DeliveryPreviewResponse["previews"] = [];
    let realDeliveryEnabled = false;
    for (let i = 0; i < inviteIds.length; i += 50) {
      checkCancelled();
      const chunk = inviteIds.slice(i, i + 50);
      const res = await apiRequest<DeliveryPreviewResponse>(
        "POST",
        `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/deliveries/preview`,
        {
          inviteIds: chunk,
          ...(messageTemplate && messageTemplate.trim()
            ? { messageTemplate: messageTemplate.trim() }
            : {}),
        },
        { signal: opts?.signal, expectedSessionGen: boundGen },
      );
      checkCancelled();
      realDeliveryEnabled = res.realDeliveryEnabled;
      allPreviews.push(...res.previews);
    }
    return {
      weddingId,
      realDeliveryEnabled,
      previews: allPreviews,
    };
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
    signal?: AbortSignal,
  ): Promise<{ realDeliveryEnabled: boolean; jobs: DeliveryJobItem[] }> {
    return apiRequest(
      "GET",
      `/api/v1/admin/weddings/${encodeURIComponent(weddingId)}/deliveries`,
      undefined,
      { signal },
    );
  },

  async downloadCsvExport(
    weddingId: string,
    type: "guests" | "rsvps" | "wishes",
  ): Promise<{ blob: Blob; filename: string }> {
    const reqGeneration = sessionStore.getGeneration();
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
      if (res.status === 401) sessionStore.notifyUnauthorized(reqGeneration);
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
