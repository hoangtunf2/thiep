import "./styles.css";
import { ApiError, adminApi, getApiBaseUrl, sessionStore, sha256ShortHex } from "./api";
import { icons } from "./icons";
import {
  aggregateDashboardMetrics,
  buildCsvPreviewBindingKey,
  executeCsvCommitGuarded,
  readCsvFileGuarded,
  type DashboardMetricsResult,
} from "./app-helpers";
import {
  buildGoogleMapsUrl,
  esc,
  formatApiErrorVi,
  formatRemaining,
  formatVnDatetime,
  isExampleTemplateUrl,
  isWeddingLockedForEdit,
  lifecycleBadge,
  slugify,
} from "./format";
import type {
  AdminUser,
  CsvCommitResponse,
  CsvPreviewResponse,
  DeliveryJobItem,
  DeliveryPreviewItem,
  GuestsResponse,
  RsvpsResponse,
  StudioRole,
  WeddingDetailResponse,
  WeddingLifecycleState,
  WeddingListItem,
  WishesResponse,
} from "./types";

type DetailTab = "info" | "expiry" | "import" | "guests" | "responses";

interface CreateWeddingFormDraft {
  title: string;
  slug: string;
  slugTouched: boolean;
  brideName: string;
  groomName: string;
  brideParents: string;
  groomParents: string;
  story: string;
  timezone: string;
  templateId: string;
  retentionDays: string;
}

interface CreateUserFormDraft {
  email: string;
  displayName: string;
  password: string;
  role: StudioRole;
  confirmed: boolean;
}

interface AppState {
  user: AdminUser | null;
  sessionExpiresAt: string | null;
  loginError: string | null;
  loginLoading: boolean;

  view: "dashboard" | "detail" | "users";
  weddings: WeddingListItem[];
  weddingsLoading: boolean;
  weddingsError: string | null;
  dashboardMetrics: DashboardMetricsResult;
  searchQuery: string;
  statusFilter: "all" | WeddingLifecycleState;

  showCreateModal: boolean;
  createLoading: boolean;
  createError: string | null;
  createForm: CreateWeddingFormDraft;

  // Studio Admin user creation screen
  userForm: CreateUserFormDraft;
  userCreateLoading: boolean;
  userCreateError: string | null;
  userCreateSuccess: AdminUser | null;

  selectedWeddingId: string | null;
  detailTab: DetailTab;
  detail: WeddingDetailResponse | null;
  detailLoading: boolean;
  detailError: string | null;

  previewDtoModal: Record<string, unknown> | null;
  revealedLinkModal: { inviteId: string; inviteUrl: string; guestName: string } | null;

  guestsData: GuestsResponse | null;
  guestsPage: number;
  guestsLoading: boolean;

  rsvpsData: RsvpsResponse | null;
  rsvpsPage: number;
  wishesData: WishesResponse | null;
  wishesPage: number;
  responsesLoading: boolean;

  csvText: string;
  csvIdempotencyKey: string;
  csvDuplicateStrategy: "create_separate" | "overwrite_existing";
  csvPreview: CsvPreviewResponse | null;
  csvPreviewBoundKey: string | null;
  csvCommit: CsvCommitResponse | null;
  csvLoading: boolean;

  shareTemplate: string;
  deliveryPreviews: DeliveryPreviewItem[];
  deliveryJobs: DeliveryJobItem[];
  deliveryLoading: boolean;

  toast: { kind: "ok" | "err"; message: string } | null;
}

const DEFAULT_SHARE_TEMPLATE =
  "{{salutation}} {{displayName}} đến chung vui trong lễ cưới của {{weddingTitle}}. Xem thiệp mời tại: {{inviteUrl}}";

function emptyCreateForm(): CreateWeddingFormDraft {
  return {
    title: "",
    slug: "",
    slugTouched: false,
    brideName: "",
    groomName: "",
    brideParents: "",
    groomParents: "",
    story: "",
    timezone: "Asia/Ho_Chi_Minh",
    templateId: "ivory",
    retentionDays: "365",
  };
}

function emptyUserForm(): CreateUserFormDraft {
  return {
    email: "",
    displayName: "",
    password: "",
    role: "couple_viewer",
    confirmed: false,
  };
}

function initialState(): AppState {
  return {
    user: null,
    sessionExpiresAt: null,
    loginError: null,
    loginLoading: false,

    view: "dashboard",
    weddings: [],
    weddingsLoading: false,
    weddingsError: null,
    dashboardMetrics: {
      status: "loading",
      totalGuests: null,
      totalRsvps: null,
      countedWeddings: 0,
      eligibleWeddings: 0,
      failedWeddings: 0,
    },
    searchQuery: "",
    statusFilter: "all",

    showCreateModal: false,
    createLoading: false,
    createError: null,
    createForm: emptyCreateForm(),

    userForm: emptyUserForm(),
    userCreateLoading: false,
    userCreateError: null,
    userCreateSuccess: null,

    selectedWeddingId: null,
    detailTab: "info",
    detail: null,
    detailLoading: false,
    detailError: null,

    previewDtoModal: null,
    revealedLinkModal: null,

    guestsData: null,
    guestsPage: 1,
    guestsLoading: false,

    rsvpsData: null,
    rsvpsPage: 1,
    wishesData: null,
    wishesPage: 1,
    responsesLoading: false,

    csvText: "",
    csvIdempotencyKey: "",
    csvDuplicateStrategy: "create_separate",
    csvPreview: null,
    csvPreviewBoundKey: null,
    csvCommit: null,
    csvLoading: false,

    shareTemplate: DEFAULT_SHARE_TEMPLATE,
    deliveryPreviews: [],
    deliveryJobs: [],
    deliveryLoading: false,

    toast: null,
  };
}

let state: AppState = initialState();
let toastTimer: number | null = null;

// Request generation counters & active AbortControllers to guarantee stale responses NEVER mutate state
let dashboardReqGen = 0;
let detailReqGen = 0;
let tabReqGen = 0;
let csvOpGen = 0;
let dashboardAbort: AbortController | null = null;
let detailAbort: AbortController | null = null;
let tabAbort: AbortController | null = null;

function abortAllInFlight(): void {
  dashboardReqGen += 1;
  detailReqGen += 1;
  tabReqGen += 1;
  csvOpGen += 1;
  dashboardAbort?.abort();
  detailAbort?.abort();
  tabAbort?.abort();
  dashboardAbort = null;
  detailAbort = null;
  tabAbort = null;
}

function resetWeddingScopedState(): void {
  csvOpGen += 1;
  state.detail = null;
  state.detailError = null;
  state.previewDtoModal = null;
  state.revealedLinkModal = null;
  state.guestsData = null;
  state.guestsPage = 1;
  state.guestsLoading = false;
  state.rsvpsData = null;
  state.rsvpsPage = 1;
  state.wishesData = null;
  state.wishesPage = 1;
  state.responsesLoading = false;
  state.csvText = "";
  state.csvIdempotencyKey = "";
  state.csvDuplicateStrategy = "create_separate";
  state.csvPreview = null;
  state.csvPreviewBoundKey = null;
  state.csvCommit = null;
  state.csvLoading = false;
  state.shareTemplate = DEFAULT_SHARE_TEMPLATE;
  state.deliveryPreviews = [];
  state.deliveryJobs = [];
  state.deliveryLoading = false;
}

function showToast(kind: "ok" | "err", message: string): void {
  state.toast = { kind, message };
  if (toastTimer !== null) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    state.toast = null;
    render();
  }, 4500);
  render();
}

function wipeAllStateOnUnauthorized(): void {
  abortAllInFlight();
  const errMsg = "Phiên đăng nhập đã hết hạn hoặc bị thu hồi (HTTP 401). Vui lòng đăng nhập lại.";
  state = initialState();
  state.loginError = errMsg;
  render();
}

sessionStore.setUnauthorizedHandler(wipeAllStateOnUnauthorized);

async function loadDashboard(): Promise<void> {
  const reqSessionGen = sessionStore.getGeneration();
  const reqGen = ++dashboardReqGen;
  dashboardAbort?.abort();
  dashboardAbort = new AbortController();
  const signal = dashboardAbort.signal;

  state.weddingsLoading = true;
  state.weddingsError = null;
  state.dashboardMetrics = {
    status: "loading",
    totalGuests: null,
    totalRsvps: null,
    countedWeddings: 0,
    eligibleWeddings: 0,
    failedWeddings: 0,
  };
  render();

  const isStale = () =>
    signal.aborted ||
    reqSessionGen !== sessionStore.getGeneration() ||
    reqGen !== dashboardReqGen;

  try {
    const res = await adminApi.listWeddings(signal);
    if (isStale()) return;

    state.weddings = res.weddings;
    state.weddingsLoading = false;
    render();

    const metrics = await aggregateDashboardMetrics(
      res.weddings,
      async (weddingId) => {
        const [g, r] = await Promise.all([
          adminApi.listGuests(weddingId, 1, 1, signal),
          adminApi.listRsvps(weddingId, 1, 1, signal),
        ]);
        return { guests: g.total, rsvps: r.total };
      },
      isStale,
    );
    if (!metrics || isStale()) return;
    state.dashboardMetrics = metrics;
  } catch (err) {
    if (isStale() || (err instanceof ApiError && err.isAborted)) return;
    state.weddingsError = formatApiErrorVi(err);
    state.weddingsLoading = false;
    state.dashboardMetrics = {
      status: "error",
      totalGuests: null,
      totalRsvps: null,
      countedWeddings: 0,
      eligibleWeddings: 0,
      failedWeddings: 1,
    };
  }
  if (!isStale()) render();
}

async function openWeddingDetail(weddingId: string, tab: DetailTab = "info"): Promise<void> {
  const reqSessionGen = sessionStore.getGeneration();
  const reqGen = ++detailReqGen;
  detailAbort?.abort();
  tabAbort?.abort();
  detailAbort = new AbortController();
  const signal = detailAbort.signal;

  const isSwitchingWedding = state.selectedWeddingId !== weddingId;
  state.view = "detail";
  state.selectedWeddingId = weddingId;
  state.detailTab = tab;
  if (isSwitchingWedding) {
    resetWeddingScopedState();
  }
  state.detailLoading = true;
  state.detailError = null;
  render();

  const isStale = () =>
    signal.aborted ||
    reqSessionGen !== sessionStore.getGeneration() ||
    reqGen !== detailReqGen ||
    state.selectedWeddingId !== weddingId;

  try {
    const detail = await adminApi.getWedding(weddingId, signal);
    if (isStale()) return;
    state.detail = detail;
    state.detailLoading = false;
    render();
    await loadTabData(weddingId, tab);
  } catch (err) {
    if (isStale() || (err instanceof ApiError && err.isAborted)) return;
    state.detailError = formatApiErrorVi(err);
    state.detailLoading = false;
    render();
  }
}

async function loadTabData(weddingId: string, tab: DetailTab): Promise<void> {
  const reqSessionGen = sessionStore.getGeneration();
  const reqGen = ++tabReqGen;
  tabAbort?.abort();
  tabAbort = new AbortController();
  const signal = tabAbort.signal;

  const isStale = () =>
    signal.aborted ||
    reqSessionGen !== sessionStore.getGeneration() ||
    reqGen !== tabReqGen ||
    state.selectedWeddingId !== weddingId ||
    state.detailTab !== tab;

  if (tab === "guests" || tab === "import") {
    state.guestsLoading = true;
    render();
    try {
      const [g, d] = await Promise.all([
        adminApi.listGuests(weddingId, state.guestsPage, 50, signal),
        adminApi.listDeliveries(weddingId, signal),
      ]);
      if (isStale()) return;
      state.guestsData = g;
      state.deliveryJobs = d.jobs;
    } catch (err) {
      if (isStale() || (err instanceof ApiError && err.isAborted)) return;
      showToast("err", formatApiErrorVi(err));
    } finally {
      if (!isStale()) {
        state.guestsLoading = false;
        render();
      }
    }
  } else if (tab === "responses") {
    state.responsesLoading = true;
    render();
    try {
      const [r, w] = await Promise.all([
        adminApi.listRsvps(weddingId, state.rsvpsPage, 50, signal),
        adminApi.listWishes(weddingId, state.wishesPage, 50, signal),
      ]);
      if (isStale()) return;
      state.rsvpsData = r;
      state.wishesData = w;
    } catch (err) {
      if (isStale() || (err instanceof ApiError && err.isAborted)) return;
      showToast("err", formatApiErrorVi(err));
    } finally {
      if (!isStale()) {
        state.responsesLoading = false;
        render();
      }
    }
  }
}

async function copyTextSafe(text: string, label: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    showToast("ok", `Đã sao chép ${label}`);
  } catch {
    showToast("err", "Trình duyệt chặn clipboard tự động — hãy chọn và sao chép thủ công.");
  }
}

function renderLogin(): string {
  return `
    <div class="login-wrap">
      <aside class="login-hero">
        <div class="login-hero-brand">
          <span class="brand-mark">${icons.rings(20)}</span>
          <div>
            <div class="brand-title">Wedding Studio Console</div>
            <div class="brand-sub">Wedding Core V1 · Cloudflare Free Preview</div>
          </div>
        </div>
        <div>
          <h2>Điều khiển thiệp cưới trực tuyến tinh gọn &amp; bảo mật.</h2>
          <p>Quản lý vòng đời thiệp 15 ngày, danh sách khách mời UTF-8, link 192-bit riêng tư, phản hồi RSVP và lời chúc trong một bảng điều khiển duy nhất.</p>
          <ul class="login-feature-list">
            <li>${icons.shield()} <span>Phiên Bearer chỉ lưu trong RAM — không dùng <code>localStorage</code></span></li>
            <li>${icons.clock()} <span>Tự động quản lý hạn 15 ngày &amp; Cron dọn dữ liệu hết hạn</span></li>
            <li>${icons.users()} <span>Cô lập dữ liệu chặt chẽ giữa các tài khoản studio / tenant</span></li>
          </ul>
        </div>
        <div class="muted" style="color:#94a3b8">Môi trường thử nghiệm dữ liệu giả · Chưa gửi tin thật</div>
      </aside>
      <div class="login-panel">
        <div class="login-card">
          <h1>Đăng nhập Studio</h1>
          <p class="muted" style="margin-top:0;margin-bottom:16px">Kết nối trực tiếp Wedding Core API (dữ liệu giả thử nghiệm).</p>
          <div class="banner banner-info">
            <strong>Bảo mật phiên:</strong> Bearer token chỉ lưu trong bộ nhớ RAM trình duyệt (không dùng <code>localStorage</code>/<code>sessionStorage</code>). Tải lại trang hoặc đăng xuất sẽ xóa ngay phiên.
          </div>
          ${state.loginError ? `<div class="banner banner-danger" role="alert">${esc(state.loginError)}</div>` : ""}
          <form id="login-form">
            <div class="field">
              <label for="login-email">Email tài khoản studio</label>
              <input id="login-email" class="input" type="email" required autocomplete="username" placeholder="hoang-preview@example.invalid" />
            </div>
            <div class="field">
              <label for="login-password">Mật khẩu</label>
              <input id="login-password" class="input" type="password" required autocomplete="current-password" placeholder="••••••••••••" />
            </div>
            <div class="field">
              <label>Core API Endpoint</label>
              <input class="input mono" type="text" readonly value="${esc(getApiBaseUrl())}" />
            </div>
            <button class="btn btn-primary" style="width:100%;min-height:44px" type="submit" ${state.loginLoading ? "disabled" : ""}>
              ${icons.shield()} ${state.loginLoading ? "Đang xác thực..." : "Đăng nhập quản trị"}
            </button>
          </form>
          <p class="field-hint" style="margin-top:14px">
            Lưu ý: Chưa có web thiệp khách mời thương mại, chưa bật gửi SMS/Messenger thật. Không có chức năng tự đăng ký công khai.
          </p>
        </div>
      </div>
    </div>
  `;
}

function renderSidebar(): string {
  const u = state.user!;
  return `
    <aside class="sidebar" aria-label="Điều hướng chính">
      <button type="button" class="sidebar-brand" id="nav-brand" title="Về trang tổng quan">
        <span class="brand-mark">${icons.rings(18)}</span>
        <div>
          <div class="brand-title">Wedding Admin</div>
          <div class="brand-sub">Studio Console V1</div>
        </div>
      </button>

      <nav class="sidebar-nav">
        <div class="nav-section-label">Không gian làm việc</div>
        <button type="button" class="nav-item ${state.view === "dashboard" ? "active" : ""}" id="nav-side-dashboard">
          ${icons.dashboard()} <span>Tổng quan &amp; Thiệp</span>
        </button>
        ${
          u.role === "studio_admin"
            ? `<button type="button" class="nav-item ${state.view === "users" ? "active" : ""}" id="btn-nav-users">
                ${icons.users()} <span>Quản lý tài khoản</span>
              </button>`
            : ""
        }
        ${
          state.view === "detail" && state.detail
            ? `
              <div class="nav-section-label" style="margin-top:12px">Thiệp đang mở</div>
              <div class="user-card" style="margin:4px 4px 0">
                <div class="user-card-name">${esc(state.detail.wedding.title)}</div>
                <div class="user-card-role">${esc(state.detail.wedding.slug)}</div>
              </div>
            `
            : ""
        }
      </nav>

      <div class="sidebar-footer">
        <div class="user-card">
          <div class="user-card-name">${esc(u.displayName)}</div>
          <div class="user-card-role">${esc(u.role)}</div>
        </div>
        <button type="button" class="btn btn-ghost-dark btn-sm" id="btn-logout">
          ${icons.logout()} <span>Đăng xuất</span>
        </button>
      </div>
    </aside>
  `;
}

function renderTopbar(): string {
  const u = state.user!;
  const heading =
    state.view === "users"
      ? "Quản lý tài khoản studio"
      : state.view === "detail" && state.detail
        ? state.detail.wedding.title
        : "Tổng quan Studio";

  return `
    <header class="topbar">
      <div class="topbar-title-group">
        ${
          state.view === "detail"
            ? `<button type="button" class="btn btn-sm" id="btn-back-dashboard">${icons.arrowLeft()} <span>Danh sách</span></button>`
            : ""
        }
        <h1 class="topbar-heading">${esc(heading)}</h1>
        <span class="env-pill">${icons.sparkles()} Preview · Dữ liệu giả</span>
      </div>
      <div class="topbar-right">
        ${
          u.role === "studio_admin"
            ? `<button type="button" class="btn btn-sm mobile-only" id="btn-mobile-users">${icons.users()} <span>Tài khoản</span></button>`
            : ""
        }
        <button type="button" class="btn btn-sm mobile-only" id="btn-mobile-logout">${icons.logout()} <span>Thoát</span></button>
      </div>
    </header>
  `;
}

function renderUsersView(): string {
  if (state.user?.role !== "studio_admin") {
    return `
      <div class="card">
        <div class="banner banner-danger">Chỉ tài khoản <code>studio_admin</code> mới có quyền quản lý và tạo tài khoản studio (HTTP 403).</div>
        <button class="btn" id="btn-back-from-users">← Quay lại tổng quan</button>
      </div>
    `;
  }
  const f = state.userForm;
  return `
    <div class="card" style="max-width:680px;margin:0 auto">
      <div class="toolbar">
        <h2 style="margin:0">Quản lý tài khoản studio (<code>studio_admin</code>)</h2>
        <button class="btn btn-sm" id="btn-back-from-users">← Về danh sách thiệp</button>
      </div>
      <div class="banner banner-info">
        Tạo tài khoản mới qua API quản trị có xác thực (<code>POST /api/v1/admin/auth/users</code>).
        Không mở đăng ký công khai, không mở lại bootstrap. Mặc định chọn quyền tối thiểu (<code>couple_viewer</code>).
      </div>
      ${state.userCreateError ? `<div class="banner banner-danger" role="alert">${esc(state.userCreateError)}</div>` : ""}
      ${
        state.userCreateSuccess
          ? `<div class="banner banner-success" role="status">
              Đã tạo tài khoản thành công: <strong>${esc(state.userCreateSuccess.displayName)}</strong>
              (<span class="mono">${esc(state.userCreateSuccess.email)}</span> · quyền <code>${esc(state.userCreateSuccess.role)}</code>).
              Hãy bàn giao mật khẩu cho người nhận qua kênh riêng an toàn (không gửi qua log/GitHub).
            </div>`
          : ""
      }
      <form id="create-user-form">
        <div class="form-grid-2">
          <div class="field">
            <label for="cu-email">Email tài khoản mới *</label>
            <input id="cu-email" class="input" type="email" required value="${esc(f.email)}" placeholder="nhan-vien-mau@example.invalid" />
          </div>
          <div class="field">
            <label for="cu-name">Tên hiển thị *</label>
            <input id="cu-name" class="input" required maxlength="120" value="${esc(f.displayName)}" placeholder="Nhân viên Studio Mẫu" />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label for="cu-password">Mật khẩu ban đầu (tối thiểu 8 ký tự) *</label>
            <input id="cu-password" class="input" type="password" required minlength="8" maxlength="128" autocomplete="new-password" value="${esc(f.password)}" placeholder="••••••••••••" />
          </div>
          <div class="field">
            <label for="cu-role">Phân quyền (ưu tiên quyền tối thiểu) *</label>
            <select id="cu-role" class="select">
              <option value="couple_viewer" ${f.role === "couple_viewer" ? "selected" : ""}>couple_viewer — Chỉ xem thiệp được gán (tối thiểu)</option>
              <option value="studio_editor" ${f.role === "studio_editor" ? "selected" : ""}>studio_editor — Tạo &amp; chỉnh sửa thiệp của mình</option>
              <option value="studio_admin" ${f.role === "studio_admin" ? "selected" : ""}>studio_admin — Toàn quyền quản trị studio</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label style="display:flex;align-items:center;gap:8px;font-weight:500">
            <input id="cu-confirm" type="checkbox" ${f.confirmed ? "checked" : ""} />
            <span>Tôi xác nhận tạo tài khoản studio mới với đúng email và mức quyền đã chọn.</span>
          </label>
        </div>
        <div class="actions-row">
          <button type="submit" class="btn btn-primary" ${state.userCreateLoading || !f.confirmed ? "disabled" : ""}>
            ${state.userCreateLoading ? "Đang tạo tài khoản..." : "Tạo tài khoản studio"}
          </button>
        </div>
      </form>
    </div>
  `;
}

function renderDashboard(): string {
  const q = state.searchQuery.trim().toLowerCase();
  const filtered = state.weddings.filter((w) => {
    if (state.statusFilter !== "all" && w.lifecycleState !== state.statusFilter) return false;
    if (!q) return true;
    return (
      w.title.toLowerCase().includes(q) ||
      w.slug.toLowerCase().includes(q) ||
      w.brideName.toLowerCase().includes(q) ||
      w.groomName.toLowerCase().includes(q)
    );
  });

  const activeCount = state.weddings.filter(
    (w) => w.lifecycleState === "active" || w.lifecycleState === "expiring_soon",
  ).length;
  const expiringCount = state.weddings.filter(
    (w) => w.lifecycleState === "expiring_soon" || w.lifecycleState === "expired_pending_cleanup",
  ).length;
  const draftCount = state.weddings.filter((w) => w.lifecycleState === "draft").length;
  const canCreate = state.user?.role !== "couple_viewer";
  const m = state.dashboardMetrics;

  const guestsValueText =
    m.status === "loading" ? "…" : m.status === "error" ? "Không xác định" : String(m.totalGuests ?? 0);
  const rsvpsValueText =
    m.status === "loading" ? "…" : m.status === "error" ? "Không xác định" : String(m.totalRsvps ?? 0);
  const metricScopeSub =
    m.status === "loading"
      ? "Đang tổng hợp từ API thật..."
      : m.status === "error"
        ? `Lỗi tải ${m.failedWeddings}/${m.eligibleWeddings} thiệp — không cộng dồn 0 giả`
        : `Tổng hợp đủ ${m.countedWeddings}/${m.eligibleWeddings} thiệp chưa purge`;

  return `
    <div class="banner banner-warn">
      <strong>Môi trường thử nghiệm dữ liệu giả (Cloudflare Free):</strong> Template web khách mời chưa triển khai (<code>PUBLIC_INVITE_ORIGIN</code> còn hostname ví dụ). Mọi link tạo ra là link kỹ thuật, chưa gửi tin thật.
    </div>

    <div class="kpi-grid">
      <div class="kpi-card">
        <div class="kpi-head">
          <div class="kpi-label">Tổng số thiệp</div>
          <span class="kpi-icon">${icons.rings(16)}</span>
        </div>
        <div class="kpi-value">${state.weddings.length}</div>
        <div class="kpi-sub">${activeCount} đang hoạt động · ${draftCount} nháp</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head">
          <div class="kpi-label">Tổng khách mời</div>
          <span class="kpi-icon">${icons.users()}</span>
        </div>
        <div class="kpi-value" style="${m.status === "error" ? "font-size:18px;color:var(--danger)" : ""}">${esc(guestsValueText)}</div>
        <div class="kpi-sub">${esc(metricScopeSub)}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-head">
          <div class="kpi-label">Tổng phản hồi RSVP</div>
          <span class="kpi-icon">${icons.heart()}</span>
        </div>
        <div class="kpi-value" style="${m.status === "error" ? "font-size:18px;color:var(--danger)" : ""}">${esc(rsvpsValueText)}</div>
        <div class="kpi-sub">${esc(metricScopeSub)}</div>
      </div>
      <div class="kpi-card ${expiringCount > 0 ? "kpi-warn" : ""}">
        <div class="kpi-head">
          <div class="kpi-label">Sắp hết hạn / Chờ dọn</div>
          <span class="kpi-icon">${icons.clock()}</span>
        </div>
        <div class="kpi-value">${expiringCount}</div>
        <div class="kpi-sub">Ngưỡng cảnh báo ≤ 3 ngày</div>
      </div>
    </div>

    ${
      expiringCount > 0
        ? `<div class="banner banner-warn">Có <strong>${expiringCount}</strong> thiệp sắp hết hạn hoặc đã hết hạn chờ Cron dọn. Hãy kiểm tra và gia hạn trước mốc hết hạn nếu cần.</div>`
        : ""
    }

    <div class="card">
      <div class="toolbar">
        <div class="toolbar-left">
          <input id="dash-search" class="input" style="max-width:300px" type="search" placeholder="Tìm theo tiêu đề, slug, cô dâu, chú rể..." value="${esc(state.searchQuery)}" />
          <select id="dash-status-filter" class="select" style="max-width:220px">
            <option value="all" ${state.statusFilter === "all" ? "selected" : ""}>Tất cả trạng thái</option>
            <option value="active" ${state.statusFilter === "active" ? "selected" : ""}>Đang hoạt động</option>
            <option value="expiring_soon" ${state.statusFilter === "expiring_soon" ? "selected" : ""}>Sắp hết hạn</option>
            <option value="draft" ${state.statusFilter === "draft" ? "selected" : ""}>Bản nháp</option>
            <option value="expired_pending_cleanup" ${state.statusFilter === "expired_pending_cleanup" ? "selected" : ""}>Hết hạn (chờ dọn)</option>
            <option value="archived" ${state.statusFilter === "archived" ? "selected" : ""}>Đã lưu trữ</option>
            <option value="purged" ${state.statusFilter === "purged" ? "selected" : ""}>Đã dọn [PURGED]</option>
          </select>
        </div>
        <div class="actions-row">
          <button class="btn" id="btn-refresh-dashboard">${icons.refresh()} <span>Làm mới</span></button>
          ${canCreate ? `<button class="btn btn-primary" id="btn-open-create">${icons.plus()} <span>Tạo thiệp mới</span></button>` : ""}
        </div>
      </div>

      ${state.weddingsError ? `<div class="banner banner-danger">${esc(state.weddingsError)}</div>` : ""}
      ${
        state.weddingsLoading
          ? `<div class="loading-box"><div class="spinner"></div><span>Đang tải danh sách thiệp...</span></div>`
          : filtered.length === 0
            ? `<div class="empty-state">Không tìm thấy thiệp nào phù hợp bộ lọc hiện tại.</div>`
            : `
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Thiệp cưới</th>
                      <th>Cô dâu &amp; Chú rể</th>
                      <th>Trạng thái</th>
                      <th>Hạn 15 ngày</th>
                      <th>Quyền</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${filtered
                      .map((w) => {
                        const b = lifecycleBadge(w.lifecycleState);
                        return `
                          <tr>
                            <td>
                              <strong>${esc(w.title)}</strong><br />
                              <span class="mono muted">${esc(w.slug)}</span>
                            </td>
                            <td>${esc(w.brideName)} &amp; ${esc(w.groomName)}</td>
                            <td><span class="badge ${b.cls}">${esc(b.label)}</span></td>
                            <td>
                              <div>${esc(formatRemaining(w.remainingSeconds))}</div>
                              <div class="muted">${w.expiresAt ? esc(formatVnDatetime(w.expiresAt)) : "—"}</div>
                            </td>
                            <td><span class="mono">${esc(w.memberRole)}</span></td>
                            <td>
                              <button class="btn btn-navy btn-sm" data-open-wedding="${esc(w.id)}">Quản lý</button>
                            </td>
                          </tr>
                        `;
                      })
                      .join("")}
                  </tbody>
                </table>
              </div>
            `
      }
    </div>
  `;
}

function renderCreateModal(): string {
  if (!state.showCreateModal) return "";
  const f = state.createForm;
  const dis = state.createLoading ? "disabled" : "";
  return `
    <div class="modal-backdrop" id="create-modal-backdrop">
      <div class="modal-box">
        <div class="toolbar" style="margin-bottom:10px">
          <h2 style="margin:0">Tạo thiệp cưới mới (Bản nháp)</h2>
          <button class="btn btn-sm" id="btn-close-create" ${dis}>Đóng</button>
        </div>
        ${state.createError ? `<div class="banner banner-danger" role="alert">${esc(state.createError)}</div>` : ""}
        <form id="create-wedding-form">
          <div class="form-grid-2">
            <div class="field">
              <label for="cw-title">Tiêu đề thiệp *</label>
              <input id="cw-title" class="input" required maxlength="200" value="${esc(f.title)}" placeholder="Lễ Thành Hôn Minh Anh & Hoàng Nam" ${dis} />
            </div>
            <div class="field">
              <label for="cw-slug">Slug định danh *</label>
              <input id="cw-slug" class="input mono" required minlength="3" maxlength="80" pattern="[a-z0-9-]+" value="${esc(f.slug)}" placeholder="minh-anh-hoang-nam-demo" ${dis} />
            </div>
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label for="cw-bride">Tên cô dâu *</label>
              <input id="cw-bride" class="input" required maxlength="120" value="${esc(f.brideName)}" placeholder="Nguyễn Minh Anh (Mẫu)" ${dis} />
            </div>
            <div class="field">
              <label for="cw-groom">Tên chú rể *</label>
              <input id="cw-groom" class="input" required maxlength="120" value="${esc(f.groomName)}" placeholder="Trần Hoàng Nam (Mẫu)" ${dis} />
            </div>
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label for="cw-bride-parents">Nhà gái (Hai họ)</label>
              <input id="cw-bride-parents" class="input" maxlength="200" value="${esc(f.brideParents)}" placeholder="Ông Nguyễn Văn A & Bà Lê Thị B" ${dis} />
            </div>
            <div class="field">
              <label for="cw-groom-parents">Nhà trai (Hai họ)</label>
              <input id="cw-groom-parents" class="input" maxlength="200" value="${esc(f.groomParents)}" placeholder="Ông Trần Văn C & Bà Phạm Thị D" ${dis} />
            </div>
          </div>
          <div class="field">
            <label for="cw-story">Câu chuyện / Lời mở đầu</label>
            <textarea id="cw-story" class="textarea" style="min-height:70px;font-family:inherit" maxlength="2000" placeholder="Nội dung giả lập minh họa..." ${dis}>${esc(f.story)}</textarea>
          </div>
          <div class="form-grid-3">
            <div class="field">
              <label for="cw-timezone">Múi giờ</label>
              <input id="cw-timezone" class="input" value="${esc(f.timezone)}" required ${dis} />
            </div>
            <div class="field">
              <label for="cw-template">Template ID</label>
              <input id="cw-template" class="input" value="${esc(f.templateId)}" required ${dis} />
            </div>
            <div class="field">
              <label for="cw-retention">Lưu trữ (ngày)</label>
              <input id="cw-retention" class="input" type="number" min="7" max="3650" value="${esc(f.retentionDays)}" required ${dis} />
            </div>
          </div>
          <div class="actions-row" style="justify-content:flex-end;margin-top:12px">
            <button type="button" class="btn" id="btn-cancel-create" ${dis}>Hủy</button>
            <button type="submit" class="btn btn-primary" id="btn-submit-create" ${dis}>
              ${state.createLoading ? "Đang tạo..." : "Tạo bản nháp"}
            </button>
          </div>
        </form>
      </div>
    </div>
  `;
}

function renderDetailInfoTab(detail: WeddingDetailResponse, locked: boolean, canWrite: boolean): string {
  const w = detail.wedding;
  const readOnly = locked || !canWrite;
  const dis = readOnly ? "disabled" : "";
  const themeAccent = typeof w.theme?.accent === "string" ? w.theme.accent : "#8C2D42";
  const themeBg = typeof w.theme?.background === "string" ? w.theme.background : "#FAF6F1";

  return `
    <div class="card">
      <div class="toolbar">
        <h3 style="margin:0">Thông tin thiệp &amp; Hai họ</h3>
        <div class="actions-row">
          <button class="btn" id="btn-preview-dto">Preview kỹ thuật</button>
          <button class="btn btn-primary" id="btn-publish-wedding" ${dis}>
            ${w.firstPublishedAt ? "Publish bản cập nhật" : "Publish lần đầu (+15 ngày)"}
          </button>
        </div>
      </div>

      <form id="edit-wedding-form">
        <div class="form-grid-2">
          <div class="field">
            <label for="ew-title">Tiêu đề thiệp</label>
            <input id="ew-title" class="input" value="${esc(w.title)}" required ${dis} />
          </div>
          <div class="field">
            <label for="ew-timezone">Múi giờ</label>
            <input id="ew-timezone" class="input" value="${esc(w.timezone)}" required ${dis} />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label for="ew-bride">Tên cô dâu</label>
            <input id="ew-bride" class="input" value="${esc(w.brideName)}" required ${dis} />
          </div>
          <div class="field">
            <label for="ew-groom">Tên chú rể</label>
            <input id="ew-groom" class="input" value="${esc(w.groomName)}" required ${dis} />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label for="ew-bride-parents">Nhà gái (Hai họ)</label>
            <input id="ew-bride-parents" class="input" value="${esc(w.draftContent?.brideParents ?? "")}" ${dis} />
          </div>
          <div class="field">
            <label for="ew-groom-parents">Nhà trai (Hai họ)</label>
            <input id="ew-groom-parents" class="input" value="${esc(w.draftContent?.groomParents ?? "")}" ${dis} />
          </div>
        </div>
        <div class="field">
          <label for="ew-story">Câu chuyện / Lời ngỏ</label>
          <textarea id="ew-story" class="textarea" style="min-height:80px;font-family:inherit" ${dis}>${esc(w.draftContent?.story ?? "")}</textarea>
        </div>
        <div class="form-grid-3">
          <div class="field">
            <label for="ew-template-id">Template ID</label>
            <input id="ew-template-id" class="input" value="${esc(w.templateId)}" ${dis} />
          </div>
          <div class="field">
            <label for="ew-accent">Màu chủ đạo</label>
            <input id="ew-accent" class="input mono" value="${esc(themeAccent)}" ${dis} />
          </div>
          <div class="field">
            <label for="ew-bg">Màu nền</label>
            <input id="ew-bg" class="input mono" value="${esc(themeBg)}" ${dis} />
          </div>
        </div>
        <div class="actions-row" style="margin-top:8px">
          <button type="submit" class="btn btn-navy" ${dis}>Lưu nháp (PATCH)</button>
        </div>
      </form>
    </div>

    <div class="card">
      <h3>Danh sách sự kiện (${detail.events.length})</h3>
      ${
        detail.events.length === 0
          ? `<div class="empty-state">Chưa có sự kiện nào. Cần ít nhất 1 sự kiện trước khi Publish.</div>`
          : `
            <div class="table-wrap" style="margin-bottom:14px">
              <table>
                <thead>
                  <tr>
                    <th>Slug</th>
                    <th>Tên sự kiện</th>
                    <th>Nhà</th>
                    <th>Ngày giờ</th>
                    <th>Địa điểm &amp; Chỉ đường</th>
                  </tr>
                </thead>
                <tbody>
                  ${detail.events
                    .map((ev) => {
                      const mapsHref = buildGoogleMapsUrl(ev.maps_url, ev.venue, ev.address);
                      return `
                        <tr>
                          <td class="mono">${esc(ev.slug)}</td>
                          <td><strong>${esc(ev.title)}</strong></td>
                          <td>${ev.side === "groom" ? "Nhà trai" : ev.side === "bride" ? "Nhà gái" : "Chung"}</td>
                          <td class="mono">${esc(ev.local_datetime)}</td>
                          <td>
                            <div>${esc(ev.venue)}</div>
                            ${ev.address ? `<div class="muted">${esc(ev.address)}</div>` : ""}
                            ${
                              mapsHref
                                ? `<a class="btn btn-sm" style="margin-top:6px;text-decoration:none" href="${esc(mapsHref)}" target="_blank" rel="noopener noreferrer">${icons.mapPin()} <span>Chỉ đường (Google Maps)</span></a>`
                                : ""
                            }
                          </td>
                        </tr>
                      `;
                    })
                    .join("")}
                </tbody>
              </table>
            </div>
          `
      }

      <form id="add-event-form">
        <h4 style="margin:8px 0 10px">Thêm / Cập nhật sự kiện (theo slug)</h4>
        <div class="form-grid-3">
          <div class="field">
            <label for="ev-slug">Slug sự kiện *</label>
            <input id="ev-slug" class="input mono" required pattern="[a-z0-9-]+" placeholder="tiec-nha-trai" ${dis} />
          </div>
          <div class="field">
            <label for="ev-side">Bên tổ chức</label>
            <select id="ev-side" class="select" ${dis}>
              <option value="both">Chung hai họ</option>
              <option value="groom">Nhà trai</option>
              <option value="bride">Nhà gái</option>
            </select>
          </div>
          <div class="field">
            <label for="ev-title">Tên sự kiện *</label>
            <input id="ev-title" class="input" required placeholder="Tiệc Cưới Chính" ${dis} />
          </div>
        </div>
        <div class="form-grid-3">
          <div class="field">
            <label for="ev-datetime">Ngày giờ (YYYY-MM-DDTHH:mm:ss) *</label>
            <input id="ev-datetime" class="input mono" required value="2027-08-20T18:00:00" ${dis} />
          </div>
          <div class="field">
            <label for="ev-venue">Địa điểm *</label>
            <input id="ev-venue" class="input" required placeholder="Trung tâm tiệc cưới mẫu" ${dis} />
          </div>
          <div class="field">
            <label for="ev-address">Địa chỉ</label>
            <input id="ev-address" class="input" placeholder="Số 01 Đường Mẫu..." ${dis} />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label for="ev-lunar">Ngày âm lịch (tùy chọn)</label>
            <input id="ev-lunar" class="input" placeholder="Ngày 18 tháng 7 năm Đinh Mùi" ${dis} />
          </div>
          <div class="field">
            <label for="ev-maps">Link bản đồ Google Maps (http/https, tùy chọn)</label>
            <input id="ev-maps" class="input" placeholder="https://maps.google.com/..." ${dis} />
          </div>
        </div>
        <button type="submit" class="btn btn-primary" ${dis}>Lưu sự kiện</button>
      </form>
    </div>

    <div class="card">
      <h3>Lịch sử Publish (${detail.revisions.length} phiên bản gần nhất)</h3>
      ${
        detail.revisions.length === 0
          ? `<div class="muted">Chưa từng Publish.</div>`
          : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Rev #</th><th>Template</th><th>Thời điểm Publish (VN)</th><th>Revision ID</th></tr></thead>
                <tbody>
                  ${detail.revisions
                    .map(
                      (rev) => `
                        <tr>
                          <td><strong>#${rev.revision_number}</strong></td>
                          <td>${esc(rev.template_id)} v${esc(rev.template_version)}</td>
                          <td>${esc(formatVnDatetime(rev.published_at))}</td>
                          <td class="mono">${esc(rev.id)}</td>
                        </tr>
                      `,
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          `
      }
    </div>
  `;
}

function renderDetailExpiryTab(detail: WeddingDetailResponse, locked: boolean, canWrite: boolean): string {
  const w = detail.wedding;
  const canAdjust =
    canWrite &&
    !locked &&
    w.lifecycleState !== "draft" &&
    w.lifecycleState !== "archived" &&
    Boolean(w.firstPublishedAt);
  const dis = canAdjust ? "" : "disabled";

  return `
    <div class="card">
      <h3>Quản lý thời hạn 15 ngày (360 giờ từ lần Publish đầu)</h3>
      <div class="kpi-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
        <div class="kpi-card">
          <div class="kpi-label">Publish lần đầu</div>
          <div style="font-weight:700;margin-top:6px">${esc(formatVnDatetime(w.firstPublishedAt))}</div>
          <div class="mono muted">${esc(w.firstPublishedAt ?? "Chưa publish")}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Hết hạn vào</div>
          <div style="font-weight:700;margin-top:6px">${esc(formatVnDatetime(w.expiresAt))}</div>
          <div class="mono muted">${esc(w.expiresAt ?? "—")}</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Còn lại · Phiên bản</div>
          <div style="font-weight:700;margin-top:6px">${esc(formatRemaining(w.remainingSeconds))}</div>
          <div class="mono muted">expiryVersion = ${w.expiryVersion}</div>
        </div>
      </div>

      ${
        !canAdjust
          ? `<div class="banner banner-warn">
              ${
                locked
                  ? "Thiệp đã hết hạn hoặc đã bị dọn vĩnh viễn [PURGED] — mọi thao tác gia hạn/rút ngắn đều bị khóa (HTTP 410)."
                  : w.lifecycleState === "draft"
                    ? "Bản nháp chưa bắt đầu tính hạn 15 ngày. Hãy Publish lần đầu để kích hoạt mốc 15 ngày."
                    : "Chỉ owner/editor mới có quyền điều chỉnh thời hạn cho thiệp đang hoạt động."
              }
            </div>`
          : `
            <div class="banner banner-info">
              Gia hạn trước mốc hết hạn sẽ <strong>giữ nguyên toàn bộ link mời và RSVP hiện có</strong> (không hồi sinh token đã thu hồi).
            </div>

            <div class="card" style="background:var(--surface-alt)">
              <h4 style="margin:0 0 10px">Gia hạn nhanh (cộng thêm ngày)</h4>
              <div class="actions-row" style="margin-bottom:10px">
                <button class="btn btn-primary" data-quick-extend="7" ${dis}>+ 7 ngày</button>
                <button class="btn btn-primary" data-quick-extend="15" ${dis}>+ 15 ngày</button>
                <button class="btn btn-primary" data-quick-extend="30" ${dis}>+ 30 ngày</button>
              </div>
              <form id="custom-extend-form" class="actions-row" style="align-items:flex-end">
                <div class="field" style="margin:0;width:160px">
                  <label for="ext-days">Số ngày gia hạn</label>
                  <input id="ext-days" class="input" type="number" min="1" max="365" value="10" required ${dis} />
                </div>
                <button type="submit" class="btn btn-navy" ${dis}>Áp dụng gia hạn</button>
              </form>
            </div>

            <div class="card" style="background:var(--surface-alt)">
              <h4 style="margin:0 0 10px">Đặt mốc giờ cụ thể / Rút ngắn có xác nhận</h4>
              <form id="exact-expiry-form">
                <div class="field">
                  <label for="exact-iso">Mốc hết hạn ISO-8601 (có múi giờ, ví dụ +07:00 hoặc Z)</label>
                  <input id="exact-iso" class="input mono" required placeholder="2027-01-15T23:59:00+07:00" ${dis} />
                </div>
                <div class="field">
                  <label style="display:flex;align-items:center;gap:8px;font-weight:500">
                    <input id="confirm-shorten" type="checkbox" ${dis} />
                    <span>Tôi xác nhận rút ngắn thời hạn nếu mốc mới sớm hơn mốc hiện tại (<code>confirmShorten=true</code>)</span>
                  </label>
                </div>
                <button type="submit" class="btn btn-danger" ${dis}>Cập nhật mốc hết hạn</button>
              </form>
            </div>
          `
      }
    </div>
  `;
}

function renderDetailImportShareTab(
  detail: WeddingDetailResponse,
  locked: boolean,
  canWrite: boolean,
): string {
  const dis = locked || !canWrite ? "disabled" : "";
  const totalGuests = state.guestsData?.total ?? 0;
  const expectedBindKey = buildCsvPreviewBindingKey(
    detail.wedding.id,
    state.csvText,
    state.csvDuplicateStrategy,
  );
  const previewIsFresh =
    Boolean(state.csvPreview) &&
    state.csvPreviewBoundKey === expectedBindKey &&
    (state.csvPreview?.errorCount ?? 1) === 0;

  return `
    <div class="banner banner-warn">
      <strong>Link kỹ thuật / chưa gửi thật:</strong> Template web thiệp khách mời chưa triển khai (<code>PUBLIC_INVITE_ORIGIN</code> còn hostname ví dụ). Tính năng chia sẻ chỉ tạo nội dung để bạn copy và đánh dấu <code>shared_manually</code>.
    </div>

    <div class="card">
      <h3>Import khách mời từ CSV (UTF-8) — gắn chặt với thiệp <code>${esc(detail.wedding.slug)}</code></h3>
      <div class="actions-row" style="margin-bottom:10px">
        <button type="button" class="btn btn-sm" id="btn-fill-sample-csv" ${dis}>Điền CSV mẫu (3 khách giả)</button>
        <label class="btn btn-sm" style="cursor:pointer">
          Tải file .csv
          <input id="csv-file-input" type="file" accept=".csv,text/csv" style="display:none" ${dis} />
        </label>
      </div>

      <div class="field">
        <label for="csv-textarea">Nội dung CSV (<code>display_name,salutation,party_size_limit,event_slugs</code>)</label>
        <textarea id="csv-textarea" class="textarea" placeholder="display_name,salutation,party_size_limit,event_slugs&#10;Nguyễn Văn Mẫu,Thân mời,2,tiec-chinh" ${dis}>${esc(state.csvText)}</textarea>
      </div>

      <div class="form-grid-2">
        <div class="field">
          <label for="csv-strategy">Chiến lược xử lý trùng tên</label>
          <select id="csv-strategy" class="select" ${dis}>
            <option value="create_separate" ${state.csvDuplicateStrategy === "create_separate" ? "selected" : ""}>Tạo khách riêng biệt (create_separate)</option>
            <option value="overwrite_existing" ${state.csvDuplicateStrategy === "overwrite_existing" ? "selected" : ""}>Ghi đè khách đã tồn tại (overwrite_existing)</option>
          </select>
        </div>
        <div class="field">
          <label for="csv-idem-key">Khóa chống lặp (Idempotency Key)</label>
          <div class="actions-row" style="flex-wrap:nowrap">
            <input id="csv-idem-key" class="input mono" value="${esc(state.csvIdempotencyKey)}" placeholder="Tự sinh theo nội dung CSV" ${dis} />
            <button type="button" class="btn btn-sm" id="btn-regen-idem" ${dis}>Khóa mới</button>
          </div>
        </div>
      </div>

      <div class="actions-row">
        <button type="button" class="btn btn-navy" id="btn-csv-preview" ${dis || state.csvLoading ? "disabled" : ""}>
          1. Xem trước &amp; kiểm lỗi từng dòng
        </button>
        <button type="button" class="btn btn-primary" id="btn-csv-commit" ${dis || state.csvLoading || !previewIsFresh ? "disabled" : ""}>
          2. Cam kết Import &amp; tạo link riêng
        </button>
      </div>
      ${
        !previewIsFresh && state.csvText.trim()
          ? `<p class="field-hint">Bắt buộc bấm <strong>Xem trước</strong> (không còn lỗi dòng) cho đúng thiệp, nội dung CSV và chiến lược hiện tại trước khi Cam kết Import.</p>`
          : ""
      }

      ${
        state.csvPreview && state.csvPreviewBoundKey === expectedBindKey
          ? `
            <div style="margin-top:16px">
              <div class="banner ${state.csvPreview.errorCount > 0 ? "banner-danger" : "banner-success"}">
                Tổng dòng: <strong>${state.csvPreview.totalRows}</strong> · Hợp lệ: <strong>${state.csvPreview.validCount}</strong> · Lỗi: <strong>${state.csvPreview.errorCount}</strong> · Cảnh báo trùng: <strong>${state.csvPreview.duplicateWarningCount}</strong>
              </div>
              ${
                state.csvPreview.errors.length > 0
                  ? `
                    <h4>Chi tiết lỗi từng dòng</h4>
                    <div class="table-wrap">
                      <table>
                        <thead><tr><th>Dòng</th><th>Trường</th><th>Mô tả lỗi</th></tr></thead>
                        <tbody>
                          ${state.csvPreview.errors
                            .map(
                              (e) => `<tr><td>${e.row}</td><td class="mono">${esc(e.field)}</td><td>${esc(e.message)}</td></tr>`,
                            )
                            .join("")}
                        </tbody>
                      </table>
                    </div>
                  `
                  : ""
              }
              ${
                state.csvPreview.duplicateWarnings.length > 0
                  ? `
                    <h4 style="margin-top:10px">Cảnh báo trùng lặp</h4>
                    <div class="table-wrap">
                      <table>
                        <thead><tr><th>Dòng</th><th>Tên khách</th><th>Lý do</th></tr></thead>
                        <tbody>
                          ${state.csvPreview.duplicateWarnings
                            .map(
                              (d) => `<tr><td>${d.row}</td><td>${esc(d.displayName)}</td><td>${esc(d.reason)}</td></tr>`,
                            )
                            .join("")}
                        </tbody>
                      </table>
                    </div>
                  `
                  : ""
              }
            </div>
          `
          : ""
      }

      ${
        state.csvCommit
          ? `
            <div class="banner banner-success" style="margin-top:14px">
              <strong>${state.csvCommit.idempotentReplay ? "Phát hiện gửi lặp an toàn (Idempotent Replay — không tạo trùng khách)!" : "Import thành công!"}</strong>
              Tạo mới: ${state.csvCommit.counts.created} · Cập nhật: ${state.csvCommit.counts.updated} · Link cấp ra: ${state.csvCommit.invites.length}.
            </div>
          `
          : ""
      }
    </div>

    <div class="card">
      <h3>Copy lời mời hàng loạt (toàn bộ phân trang) &amp; Đánh dấu đã chia sẻ thủ công</h3>
      <div class="field">
        <label for="share-template">Mẫu lời mời (hỗ trợ <code>{{salutation}}</code>, <code>{{displayName}}</code>, <code>{{weddingTitle}}</code>, <code>{{inviteUrl}}</code>)</label>
        <textarea id="share-template" class="textarea" style="min-height:70px;font-family:inherit" ${dis}>${esc(state.shareTemplate)}</textarea>
      </div>
      <div class="actions-row" style="margin-bottom:12px">
        <button class="btn btn-navy" id="btn-generate-bulk-share" ${dis || totalGuests === 0 || state.deliveryLoading ? "disabled" : ""}>
          ${state.deliveryLoading ? "Đang gom toàn bộ trang khách..." : `Tạo lời mời cho toàn bộ khách đang có link (tổng ${totalGuests} khách)`}
        </button>
        ${
          state.deliveryPreviews.length > 0
            ? `<button class="btn btn-primary" id="btn-copy-all-shares">Copy toàn bộ (${state.deliveryPreviews.length} lời mời)</button>`
            : ""
        }
      </div>

      ${
        state.deliveryPreviews.length > 0
          ? `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Khách mời</th><th>Nội dung chia sẻ (Link kỹ thuật)</th><th>Thao tác</th></tr></thead>
                <tbody>
                  ${state.deliveryPreviews
                    .map(
                      (p, idx) => `
                        <tr>
                          <td><strong>${esc(p.displayName)}</strong><div class="muted">${esc(p.salutation)}</div></td>
                          <td>
                            <div style="white-space:pre-wrap;font-size:12px">${esc(p.messageText)}</div>
                            ${isExampleTemplateUrl(p.inviteUrl) ? `<span class="badge badge-warn" style="margin-top:4px">Link kỹ thuật · chưa gửi thật</span>` : ""}
                          </td>
                          <td>
                            <div class="actions-row">
                              <button class="btn btn-sm" data-copy-share-idx="${idx}">Copy lời mời</button>
                              <button class="btn btn-sm btn-primary" data-mark-shared-idx="${idx}" ${dis}>Đánh dấu đã chia sẻ</button>
                            </div>
                          </td>
                        </tr>
                      `,
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          `
          : `<div class="muted">Bấm nút tạo lời mời để hệ thống tự duyệt đủ tất cả các trang khách mời (kể cả &gt;50 khách) và gọi <code>/deliveries/preview</code> theo từng lô 50.</div>`
      }

      ${
        state.deliveryJobs.length > 0
          ? `
            <h4 style="margin-top:16px">Lịch sử chia sẻ gần đây (${state.deliveryJobs.length})</h4>
            <div class="table-wrap">
              <table>
                <thead><tr><th>Kênh</th><th>Trạng thái</th><th>Cập nhật (VN)</th></tr></thead>
                <tbody>
                  ${state.deliveryJobs
                    .slice(0, 10)
                    .map(
                      (j) => `
                        <tr>
                          <td class="mono">${esc(j.channel)}</td>
                          <td><span class="badge badge-active">${esc(j.status)}</span></td>
                          <td>${esc(formatVnDatetime(j.updated_at))}</td>
                        </tr>
                      `,
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          `
          : ""
      }
    </div>
  `;
}

function renderDetailGuestsTab(locked: boolean, canWrite: boolean): string {
  if (state.guestsLoading) {
    return `<div class="card"><div class="loading-box"><div class="spinner"></div><span>Đang tải danh sách khách mời...</span></div></div>`;
  }
  const gData = state.guestsData;
  const dis = locked || !canWrite ? "disabled" : "";
  if (!gData || gData.guests.length === 0) {
    return `<div class="card"><div class="empty-state">Chưa có khách mời nào trong thiệp này. Hãy chuyển sang tab <strong>Import CSV &amp; Chia sẻ</strong>.</div></div>`;
  }

  const totalPages = Math.max(1, Math.ceil(gData.total / gData.limit));
  return `
    <div class="card">
      <div class="toolbar">
        <h3 style="margin:0">Danh sách khách mời (đang hiển thị ${gData.guests.length} / tổng ${gData.total})</h3>
        <div class="actions-row">
          <button class="btn btn-sm" id="btn-guests-prev" ${gData.page <= 1 ? "disabled" : ""}>← Trang trước</button>
          <span class="muted" style="padding:4px 6px">Trang ${gData.page} / ${totalPages}</span>
          <button class="btn btn-sm" id="btn-guests-next" ${gData.page >= totalPages ? "disabled" : ""}>Trang sau →</button>
        </div>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Khách mời</th>
              <th>Giới hạn người</th>
              <th>Mở thiệp gần nhất</th>
              <th>Trạng thái link</th>
              <th>Thao tác</th>
            </tr>
          </thead>
          <tbody>
            ${gData.guests
              .map(
                (g) => `
                  <tr>
                    <td><strong>${esc(g.displayName)}</strong><div class="muted">${esc(g.salutation)}</div></td>
                    <td>${g.partySizeLimit}</td>
                    <td>${g.lastOpenedAt ? esc(formatVnDatetime(g.lastOpenedAt)) : `<span class="muted">Chưa mở</span>`}</td>
                    <td>${g.activeInviteId ? `<span class="badge badge-active">Đang hoạt động</span>` : `<span class="badge badge-muted">Chưa có / Đã thu hồi</span>`}</td>
                    <td>
                      <div class="actions-row">
                        ${
                          g.activeInviteId
                            ? `
                              <button class="btn btn-sm" data-reveal-invite="${esc(g.activeInviteId)}" data-guest-name="${esc(g.displayName)}" ${dis}>Hiện link</button>
                              <button class="btn btn-sm" data-reissue-guest="${esc(g.id)}" ${dis}>Xoay link</button>
                              <button class="btn btn-sm btn-danger" data-revoke-invite="${esc(g.activeInviteId)}" ${dis}>Thu hồi</button>
                            `
                            : `<button class="btn btn-sm btn-primary" data-issue-guest="${esc(g.id)}" ${dis}>Cấp link mới</button>`
                        }
                      </div>
                    </td>
                  </tr>
                `,
              )
              .join("")}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderDetailResponsesTab(): string {
  if (state.responsesLoading) {
    return `<div class="card"><div class="loading-box"><div class="spinner"></div><span>Đang tải RSVP &amp; lời chúc...</span></div></div>`;
  }
  const rData = state.rsvpsData;
  const wData = state.wishesData;

  return `
    <div class="card">
      <div class="toolbar">
        <h3 style="margin:0">Xuất dữ liệu CSV theo quyền (UTF-8 BOM)</h3>
        <div class="actions-row">
          <button class="btn btn-navy btn-sm" data-export-csv="guests">Xuất CSV Khách mời</button>
          <button class="btn btn-navy btn-sm" data-export-csv="rsvps">Xuất CSV RSVP</button>
          <button class="btn btn-navy btn-sm" data-export-csv="wishes">Xuất CSV Lời chúc</button>
        </div>
      </div>
    </div>

    <div class="card">
      <h3>Phản hồi RSVP (${rData?.total ?? 0})</h3>
      ${
        rData && rData.summaryByEvent.length > 0
          ? `
            <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">
              ${rData.summaryByEvent
                .map(
                  (s) => `
                    <div class="kpi-card">
                      <div class="kpi-label mono">${esc(s.eventId.slice(0, 16))}</div>
                      <div style="font-size:14px;margin-top:6px">
                        <strong>${s.attendingCount}</strong> tham dự (${s.attendingPartySize} người) · ${s.maybeCount} có thể · ${s.declinedCount} từ chối
                      </div>
                    </div>
                  `,
                )
                .join("")}
            </div>
          `
          : ""
      }
      ${
        !rData || rData.rsvps.length === 0
          ? `<div class="empty-state">Chưa có phản hồi RSVP nào.</div>`
          : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Khách</th><th>Sự kiện</th><th>Trạng thái</th><th>Số người</th><th>Ghi chú</th><th>Cập nhật (VN)</th></tr></thead>
                <tbody>
                  ${rData.rsvps
                    .map(
                      (r) => `
                        <tr>
                          <td><strong>${esc(r.guestDisplayName)}</strong></td>
                          <td>${esc(r.eventTitle)}</td>
                          <td><span class="badge ${r.status === "attending" ? "badge-active" : r.status === "maybe" ? "badge-warn" : "badge-muted"}">${esc(r.status)}</span></td>
                          <td>${r.partySize}</td>
                          <td>${esc(r.note ?? "—")}</td>
                          <td>${esc(formatVnDatetime(r.updatedAt))}</td>
                        </tr>
                      `,
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          `
      }
    </div>

    <div class="card">
      <h3>Lời chúc riêng tư (${wData?.total ?? 0})</h3>
      ${
        !wData || wData.wishes.length === 0
          ? `<div class="empty-state">Chưa có lời chúc nào.</div>`
          : `
            <div class="table-wrap">
              <table>
                <thead><tr><th>Khách</th><th>Nội dung lời chúc</th><th>Kiểm duyệt</th><th>Thời gian (VN)</th></tr></thead>
                <tbody>
                  ${wData.wishes
                    .map(
                      (w) => `
                        <tr>
                          <td><strong>${esc(w.guestDisplayName)}</strong></td>
                          <td>${esc(w.message)}</td>
                          <td><span class="badge badge-draft">${esc(w.moderationStatus)}</span></td>
                          <td>${esc(formatVnDatetime(w.createdAt))}</td>
                        </tr>
                      `,
                    )
                    .join("")}
                </tbody>
              </table>
            </div>
          `
      }
    </div>
  `;
}

function renderDetailView(): string {
  if (state.detailLoading) {
    return `<div class="card"><div class="loading-box"><div class="spinner"></div><span>Đang tải chi tiết thiệp...</span></div></div>`;
  }
  if (state.detailError || !state.detail) {
    return `
      <div class="card">
        <div class="banner banner-danger">${esc(state.detailError ?? "Không tải được chi tiết thiệp.")}</div>
        <button class="btn" id="btn-back-dashboard-err">← Quay lại danh sách</button>
      </div>
    `;
  }

  const w = state.detail.wedding;
  const badge = lifecycleBadge(w.lifecycleState);
  const locked = isWeddingLockedForEdit(w.lifecycleState);
  const canWrite = state.user?.role !== "couple_viewer";

  return `
    <div class="card">
      <div class="toolbar" style="margin-bottom:6px">
        <div>
          <h2 style="margin:0">${esc(w.title)} <span class="badge ${badge.cls}">${esc(badge.label)}</span></h2>
          <div class="muted" style="margin-top:4px">
            Slug: <span class="mono">${esc(w.slug)}</span> · Hạn: <strong>${esc(formatRemaining(w.remainingSeconds))}</strong>
          </div>
        </div>
        <div class="actions-row">
          <button class="btn btn-sm" id="btn-reload-detail">Tải lại</button>
        </div>
      </div>
      ${
        locked
          ? `<div class="banner banner-danger" style="margin-top:10px;margin-bottom:0">
              Thiệp đang ở trạng thái <strong>${esc(badge.label)}</strong>. Mọi nút chỉnh sửa, publish, gia hạn và import đã bị khóa theo chính sách vòng đời.
            </div>`
          : ""
      }
    </div>

    <nav class="tabs" aria-label="Quản lý thiệp">
      <button class="tab-btn ${state.detailTab === "info" ? "active" : ""}" data-tab="info">${icons.rings(15)} <span>Thông tin &amp; Sự kiện</span></button>
      <button class="tab-btn ${state.detailTab === "expiry" ? "active" : ""}" data-tab="expiry">${icons.clock()} <span>Thời hạn 15 ngày</span></button>
      <button class="tab-btn ${state.detailTab === "import" ? "active" : ""}" data-tab="import">${icons.upload()} <span>Import CSV &amp; Chia sẻ</span></button>
      <button class="tab-btn ${state.detailTab === "guests" ? "active" : ""}" data-tab="guests">${icons.users()} <span>Khách mời</span></button>
      <button class="tab-btn ${state.detailTab === "responses" ? "active" : ""}" data-tab="responses">${icons.heart()} <span>RSVP, Lời chúc &amp; CSV</span></button>
    </nav>

    ${
      state.detailTab === "info"
        ? renderDetailInfoTab(state.detail, locked, canWrite)
        : state.detailTab === "expiry"
          ? renderDetailExpiryTab(state.detail, locked, canWrite)
          : state.detailTab === "import"
            ? renderDetailImportShareTab(state.detail, locked, canWrite)
            : state.detailTab === "guests"
              ? renderDetailGuestsTab(locked, canWrite)
              : renderDetailResponsesTab()
    }
  `;
}

function renderExtraModals(): string {
  let html = "";
  if (state.previewDtoModal) {
    html += `
      <div class="modal-backdrop" id="preview-modal-backdrop">
        <div class="modal-box">
          <div class="toolbar">
            <h3 style="margin:0">Preview kỹ thuật (DTO thực tế từ API)</h3>
            <button class="btn btn-sm" id="btn-close-preview">Đóng</button>
          </div>
          <div class="banner banner-info">Đây là dữ liệu DTO chuẩn hóa (<code>/preview</code>), không dùng token khách thật và chưa có giao diện thiệp khách mời.</div>
          <pre class="code-block">${esc(JSON.stringify(state.previewDtoModal, null, 2))}</pre>
        </div>
      </div>
    `;
  }
  if (state.revealedLinkModal) {
    const m = state.revealedLinkModal;
    html += `
      <div class="modal-backdrop" id="reveal-modal-backdrop">
        <div class="modal-box">
          <div class="toolbar">
            <h3 style="margin:0">Link mời riêng — ${esc(m.guestName)}</h3>
            <button class="btn btn-sm" id="btn-close-reveal">Đóng</button>
          </div>
          ${
            isExampleTemplateUrl(m.inviteUrl)
              ? `<div class="banner banner-warn">Link kỹ thuật (hostname ví dụ — web khách mời chưa triển khai, chưa gửi thật).</div>`
              : ""
          }
          <div class="code-block" style="margin-bottom:12px">${esc(m.inviteUrl)}</div>
          <div class="actions-row">
            <button class="btn btn-primary" id="btn-copy-revealed-link">Copy link mời</button>
          </div>
        </div>
      </div>
    `;
  }
  return html;
}

function render(): void {
  const root = document.getElementById("app");
  if (!root) return;

  if (!state.user) {
    root.innerHTML = renderLogin();
    bindLoginEvents();
    return;
  }

  root.innerHTML = `
    <div class="app-shell">
      ${renderSidebar()}
      <div class="workspace-col">
        ${renderTopbar()}
        <main class="main-container">
          ${
            state.view === "dashboard"
              ? renderDashboard()
              : state.view === "users"
                ? renderUsersView()
                : renderDetailView()
          }
        </main>
      </div>
    </div>
    ${renderCreateModal()}
    ${renderExtraModals()}
    ${state.toast ? `<div class="toast ${state.toast.kind === "ok" ? "toast-ok" : "toast-err"}" role="status">${esc(state.toast.message)}</div>` : ""}
  `;

  bindAppEvents();
}

function bindLoginEvents(): void {
  const form = document.getElementById("login-form") as HTMLFormElement | null;
  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.loginLoading) return;
    // Capture inputs BEFORE render()
    const email = (document.getElementById("login-email") as HTMLInputElement).value.trim();
    const password = (document.getElementById("login-password") as HTMLInputElement).value;
    state.loginLoading = true;
    state.loginError = null;
    render();
    try {
      const res = await adminApi.login(email, password);
      const reqGen = res.sessionGeneration;
      const verified = await adminApi.me();
      if (reqGen !== sessionStore.getGeneration()) return;
      state.user = verified.user;
      state.sessionExpiresAt = res.expiresAt;
      state.loginLoading = false;
      state.view = "dashboard";
      render();
      await loadDashboard();
    } catch (err) {
      state.loginLoading = false;
      state.loginError = formatApiErrorVi(err);
      render();
    }
  });
}

function bindAppEvents(): void {
  const goDashboard = () => {
    detailAbort?.abort();
    tabAbort?.abort();
    state.view = "dashboard";
    state.selectedWeddingId = null;
    resetWeddingScopedState();
    render();
    void loadDashboard();
  };

  document.getElementById("nav-brand")?.addEventListener("click", goDashboard);
  document.getElementById("nav-side-dashboard")?.addEventListener("click", goDashboard);
  document.getElementById("btn-back-dashboard")?.addEventListener("click", goDashboard);
  document.getElementById("btn-back-dashboard-err")?.addEventListener("click", goDashboard);
  document.getElementById("btn-back-from-users")?.addEventListener("click", goDashboard);

  const openUsersView = () => {
    if (state.view === "users") {
      goDashboard();
      return;
    }
    abortAllInFlight();
    state.view = "users";
    state.selectedWeddingId = null;
    resetWeddingScopedState();
    state.userCreateError = null;
    state.userCreateSuccess = null;
    render();
  };

  document.getElementById("btn-nav-users")?.addEventListener("click", openUsersView);
  document.getElementById("btn-mobile-users")?.addEventListener("click", openUsersView);

  const doLogout = async () => {
    abortAllInFlight();
    state = initialState();
    render();
    await adminApi.logout();
  };

  document.getElementById("btn-logout")?.addEventListener("click", doLogout);
  document.getElementById("btn-mobile-logout")?.addEventListener("click", doLogout);

  // Studio Admin Users screen events
  const cuEmail = document.getElementById("cu-email") as HTMLInputElement | null;
  const cuName = document.getElementById("cu-name") as HTMLInputElement | null;
  const cuPass = document.getElementById("cu-password") as HTMLInputElement | null;
  const cuRole = document.getElementById("cu-role") as HTMLSelectElement | null;
  const cuConfirm = document.getElementById("cu-confirm") as HTMLInputElement | null;

  cuEmail?.addEventListener("input", () => {
    state.userForm.email = cuEmail.value;
  });
  cuName?.addEventListener("input", () => {
    state.userForm.displayName = cuName.value;
  });
  cuPass?.addEventListener("input", () => {
    state.userForm.password = cuPass.value;
  });
  cuRole?.addEventListener("change", () => {
    state.userForm.role = cuRole.value as StudioRole;
  });
  cuConfirm?.addEventListener("change", () => {
    state.userForm.confirmed = cuConfirm.checked;
    render();
  });

  document.getElementById("create-user-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.userCreateLoading) return;
    const reqSessionGen = sessionStore.getGeneration();
    // Capture inputs BEFORE render()
    const email = (document.getElementById("cu-email") as HTMLInputElement).value.trim();
    const displayName = (document.getElementById("cu-name") as HTMLInputElement).value.trim();
    const password = (document.getElementById("cu-password") as HTMLInputElement).value;
    const role = (document.getElementById("cu-role") as HTMLSelectElement).value as StudioRole;
    const confirmed = (document.getElementById("cu-confirm") as HTMLInputElement).checked;
    state.userForm = { email, displayName, password, role, confirmed };

    if (!confirmed) {
      state.userCreateError = "Vui lòng tick xác nhận trước khi tạo tài khoản studio.";
      render();
      return;
    }

    state.userCreateLoading = true;
    state.userCreateError = null;
    state.userCreateSuccess = null;
    render();

    try {
      const res = await adminApi.createStudioUser({ email, displayName, password, role });
      if (reqSessionGen !== sessionStore.getGeneration()) return;
      state.userCreateLoading = false;
      state.userCreateSuccess = res.user;
      state.userForm = emptyUserForm();
      showToast("ok", `Đã tạo tài khoản ${res.user.email} (${res.user.role})`);
      render();
    } catch (err) {
      if (reqSessionGen !== sessionStore.getGeneration()) return;
      state.userCreateLoading = false;
      state.userCreateError = formatApiErrorVi(err);
      render();
    }
  });

  // Dashboard filters & actions
  const searchInput = document.getElementById("dash-search") as HTMLInputElement | null;
  searchInput?.addEventListener("input", () => {
    state.searchQuery = searchInput.value;
    render();
    const el = document.getElementById("dash-search") as HTMLInputElement | null;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  });

  const filterSel = document.getElementById("dash-status-filter") as HTMLSelectElement | null;
  filterSel?.addEventListener("change", () => {
    state.statusFilter = filterSel.value as AppState["statusFilter"];
    render();
  });

  document.getElementById("btn-refresh-dashboard")?.addEventListener("click", () => {
    void loadDashboard();
  });

  document.getElementById("btn-open-create")?.addEventListener("click", () => {
    state.showCreateModal = true;
    state.createError = null;
    state.createForm = emptyCreateForm();
    render();
  });

  document.querySelectorAll<HTMLElement>("[data-open-wedding]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.openWedding;
      if (id) void openWeddingDetail(id, "info");
    });
  });

  // Create modal — controlled inputs + capture payload BEFORE render() + preserve on error + lock double submit
  const closeCreate = () => {
    if (state.createLoading) return;
    state.showCreateModal = false;
    state.createError = null;
    render();
  };
  document.getElementById("btn-close-create")?.addEventListener("click", closeCreate);
  document.getElementById("btn-cancel-create")?.addEventListener("click", closeCreate);

  const cwTitle = document.getElementById("cw-title") as HTMLInputElement | null;
  const cwSlug = document.getElementById("cw-slug") as HTMLInputElement | null;
  const cwBride = document.getElementById("cw-bride") as HTMLInputElement | null;
  const cwGroom = document.getElementById("cw-groom") as HTMLInputElement | null;
  const cwBrideParents = document.getElementById("cw-bride-parents") as HTMLInputElement | null;
  const cwGroomParents = document.getElementById("cw-groom-parents") as HTMLInputElement | null;
  const cwStory = document.getElementById("cw-story") as HTMLTextAreaElement | null;
  const cwTz = document.getElementById("cw-timezone") as HTMLInputElement | null;
  const cwTpl = document.getElementById("cw-template") as HTMLInputElement | null;
  const cwRet = document.getElementById("cw-retention") as HTMLInputElement | null;

  cwSlug?.addEventListener("input", () => {
    state.createForm.slugTouched = true;
    state.createForm.slug = cwSlug.value;
  });
  cwTitle?.addEventListener("input", () => {
    state.createForm.title = cwTitle.value;
    if (!state.createForm.slugTouched && cwSlug) {
      const autoSlug = slugify(cwTitle.value);
      state.createForm.slug = autoSlug;
      cwSlug.value = autoSlug;
    }
  });
  cwBride?.addEventListener("input", () => {
    state.createForm.brideName = cwBride.value;
  });
  cwGroom?.addEventListener("input", () => {
    state.createForm.groomName = cwGroom.value;
  });
  cwBrideParents?.addEventListener("input", () => {
    state.createForm.brideParents = cwBrideParents.value;
  });
  cwGroomParents?.addEventListener("input", () => {
    state.createForm.groomParents = cwGroomParents.value;
  });
  cwStory?.addEventListener("input", () => {
    state.createForm.story = cwStory.value;
  });
  cwTz?.addEventListener("input", () => {
    state.createForm.timezone = cwTz.value;
  });
  cwTpl?.addEventListener("input", () => {
    state.createForm.templateId = cwTpl.value;
  });
  cwRet?.addEventListener("input", () => {
    state.createForm.retentionDays = cwRet.value;
  });

  document.getElementById("create-wedding-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.createLoading) return;
    const reqSessionGen = sessionStore.getGeneration();

    // P0-1 FIX: Capture ALL form fields BEFORE setting createLoading=true and calling render()!
    const title = (document.getElementById("cw-title") as HTMLInputElement).value.trim();
    const slug = (document.getElementById("cw-slug") as HTMLInputElement).value.trim();
    const brideName = (document.getElementById("cw-bride") as HTMLInputElement).value.trim();
    const groomName = (document.getElementById("cw-groom") as HTMLInputElement).value.trim();
    const brideParents = (document.getElementById("cw-bride-parents") as HTMLInputElement).value.trim();
    const groomParents = (document.getElementById("cw-groom-parents") as HTMLInputElement).value.trim();
    const story = (document.getElementById("cw-story") as HTMLTextAreaElement).value.trim();
    const timezone = (document.getElementById("cw-timezone") as HTMLInputElement).value.trim();
    const templateId = (document.getElementById("cw-template") as HTMLInputElement).value.trim();
    const retentionDaysStr = (document.getElementById("cw-retention") as HTMLInputElement).value.trim();
    const retentionDays = Number(retentionDaysStr) || 365;

    state.createForm = {
      title,
      slug,
      slugTouched: true,
      brideName,
      groomName,
      brideParents,
      groomParents,
      story,
      timezone,
      templateId,
      retentionDays: retentionDaysStr || "365",
    };

    state.createLoading = true;
    state.createError = null;
    render();

    try {
      const created = await adminApi.createWedding({
        slug,
        title,
        brideName,
        groomName,
        timezone,
        templateId,
        templateVersion: "1",
        theme: { accent: "#8C2D42", background: "#FAF6F1" },
        draftContent: {
          ...(brideParents ? { brideParents } : {}),
          ...(groomParents ? { groomParents } : {}),
          ...(story ? { story } : {}),
        },
        retentionDays,
      });
      if (reqSessionGen !== sessionStore.getGeneration()) return;
      state.showCreateModal = false;
      state.createLoading = false;
      state.createForm = emptyCreateForm();
      showToast("ok", "Đã tạo bản nháp thiệp mới!");
      await openWeddingDetail(created.wedding.id, "info");
    } catch (err) {
      if (reqSessionGen !== sessionStore.getGeneration()) return;
      state.createLoading = false;
      state.createError = formatApiErrorVi(err);
      // Preserves state.createForm so user does NOT lose typed inputs on error!
      render();
    }
  });

  // Detail tabs & reload
  const wid = state.selectedWeddingId;
  document.getElementById("btn-reload-detail")?.addEventListener("click", () => {
    if (wid) void openWeddingDetail(wid, state.detailTab);
  });

  document.querySelectorAll<HTMLElement>("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.tab as DetailTab;
      if (!wid || !tab) return;
      state.detailTab = tab;
      render();
      void loadTabData(wid, tab);
    });
  });

  // Info tab forms
  document.getElementById("edit-wedding-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!wid) return;
    const reqSessionGen = sessionStore.getGeneration();
    const targetWid = wid;
    const payload = {
      title: (document.getElementById("ew-title") as HTMLInputElement).value.trim(),
      timezone: (document.getElementById("ew-timezone") as HTMLInputElement).value.trim(),
      brideName: (document.getElementById("ew-bride") as HTMLInputElement).value.trim(),
      groomName: (document.getElementById("ew-groom") as HTMLInputElement).value.trim(),
      templateId: (document.getElementById("ew-template-id") as HTMLInputElement).value.trim(),
      theme: {
        accent: (document.getElementById("ew-accent") as HTMLInputElement).value.trim(),
        background: (document.getElementById("ew-bg") as HTMLInputElement).value.trim(),
      },
      draftContent: {
        brideParents: (document.getElementById("ew-bride-parents") as HTMLInputElement).value.trim(),
        groomParents: (document.getElementById("ew-groom-parents") as HTMLInputElement).value.trim(),
        story: (document.getElementById("ew-story") as HTMLTextAreaElement).value.trim(),
      },
    };
    try {
      await adminApi.patchWedding(targetWid, payload);
      if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== targetWid) return;
      showToast("ok", "Đã lưu nháp thành công!");
      await openWeddingDetail(targetWid, "info");
    } catch (err) {
      if (reqSessionGen !== sessionStore.getGeneration()) return;
      showToast("err", formatApiErrorVi(err));
    }
  });

  document.getElementById("btn-preview-dto")?.addEventListener("click", async () => {
    if (!wid) return;
    const reqSessionGen = sessionStore.getGeneration();
    const targetWid = wid;
    try {
      const res = await adminApi.previewWedding(targetWid);
      if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== targetWid) return;
      state.previewDtoModal = res.preview;
      render();
    } catch (err) {
      if (reqSessionGen !== sessionStore.getGeneration()) return;
      showToast("err", formatApiErrorVi(err));
    }
  });

  document.getElementById("btn-publish-wedding")?.addEventListener("click", async () => {
    if (!wid) return;
    const reqSessionGen = sessionStore.getGeneration();
    const targetWid = wid;
    try {
      const res = await adminApi.publishWedding(targetWid);
      if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== targetWid) return;
      showToast(
        "ok",
        `Đã Publish phiên bản #${res.revision.revisionNumber} (hạn tới ${formatVnDatetime(res.expiresAt)})`,
      );
      await openWeddingDetail(targetWid, "info");
    } catch (err) {
      if (reqSessionGen !== sessionStore.getGeneration()) return;
      showToast("err", formatApiErrorVi(err));
    }
  });

  document.getElementById("add-event-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!wid) return;
    const reqSessionGen = sessionStore.getGeneration();
    const targetWid = wid;
    const mapsVal = (document.getElementById("ev-maps") as HTMLInputElement).value.trim();
    const lunarVal = (document.getElementById("ev-lunar") as HTMLInputElement).value.trim();
    const payload = {
      slug: (document.getElementById("ev-slug") as HTMLInputElement).value.trim(),
      side: (document.getElementById("ev-side") as HTMLSelectElement).value as "groom" | "bride" | "both",
      title: (document.getElementById("ev-title") as HTMLInputElement).value.trim(),
      localDatetime: (document.getElementById("ev-datetime") as HTMLInputElement).value.trim(),
      timezone: state.detail?.wedding.timezone ?? "Asia/Ho_Chi_Minh",
      venue: (document.getElementById("ev-venue") as HTMLInputElement).value.trim(),
      address: (document.getElementById("ev-address") as HTMLInputElement).value.trim(),
      mapsUrl: mapsVal || null,
      lunarDateDisplay: lunarVal || null,
      sortOrder: (state.detail?.events.length ?? 0) + 1,
    };
    try {
      await adminApi.upsertEvent(targetWid, payload);
      if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== targetWid) return;
      showToast("ok", "Đã lưu sự kiện!");
      await openWeddingDetail(targetWid, "info");
    } catch (err) {
      if (reqSessionGen !== sessionStore.getGeneration()) return;
      showToast("err", formatApiErrorVi(err));
    }
  });

  // Expiry tab
  document.querySelectorAll<HTMLElement>("[data-quick-extend]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!wid || !state.detail) return;
      const reqSessionGen = sessionStore.getGeneration();
      const targetWid = wid;
      const days = Number(btn.dataset.quickExtend);
      try {
        const res = await adminApi.updateExpiry(targetWid, {
          extendDays: days,
          expectedVersion: state.detail.wedding.expiryVersion,
        });
        if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== targetWid) return;
        showToast("ok", `Đã gia hạn +${days} ngày (hạn mới: ${formatVnDatetime(res.expiresAt)})`);
        await openWeddingDetail(targetWid, "expiry");
      } catch (err) {
        if (reqSessionGen !== sessionStore.getGeneration()) return;
        showToast("err", formatApiErrorVi(err));
      }
    });
  });

  document.getElementById("custom-extend-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!wid || !state.detail) return;
    const reqSessionGen = sessionStore.getGeneration();
    const targetWid = wid;
    const days = Number((document.getElementById("ext-days") as HTMLInputElement).value);
    try {
      const res = await adminApi.updateExpiry(targetWid, {
        extendDays: days,
        expectedVersion: state.detail.wedding.expiryVersion,
      });
      if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== targetWid) return;
      showToast("ok", `Đã gia hạn +${days} ngày (expiryVersion=${res.expiryVersion})`);
      await openWeddingDetail(targetWid, "expiry");
    } catch (err) {
      if (reqSessionGen !== sessionStore.getGeneration()) return;
      showToast("err", formatApiErrorVi(err));
    }
  });

  document.getElementById("exact-expiry-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!wid || !state.detail) return;
    const reqSessionGen = sessionStore.getGeneration();
    const targetWid = wid;
    const expiresAt = (document.getElementById("exact-iso") as HTMLInputElement).value.trim();
    const confirmShorten = (document.getElementById("confirm-shorten") as HTMLInputElement).checked;
    try {
      const res = await adminApi.updateExpiry(targetWid, {
        expiresAt,
        confirmShorten,
        expectedVersion: state.detail.wedding.expiryVersion,
      });
      if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== targetWid) return;
      showToast("ok", `Đã cập nhật mốc hết hạn mới: ${formatVnDatetime(res.expiresAt)}`);
      await openWeddingDetail(targetWid, "expiry");
    } catch (err) {
      if (reqSessionGen !== sessionStore.getGeneration()) return;
      showToast("err", formatApiErrorVi(err));
    }
  });

  // Import CSV & Share tab — invalidate preview & bump csvOpGen whenever CSV text or file selection changes!
  const csvArea = document.getElementById("csv-textarea") as HTMLTextAreaElement | null;
  csvArea?.addEventListener("input", () => {
    csvOpGen += 1;
    state.csvText = csvArea.value;
    state.csvPreview = null;
    state.csvPreviewBoundKey = null;
    state.csvCommit = null;
    const commitBtn = document.getElementById("btn-csv-commit") as HTMLButtonElement | null;
    if (commitBtn) commitBtn.disabled = true;
  });

  const csvStrat = document.getElementById("csv-strategy") as HTMLSelectElement | null;
  csvStrat?.addEventListener("change", () => {
    state.csvDuplicateStrategy = csvStrat.value as "create_separate" | "overwrite_existing";
    state.csvPreview = null;
    state.csvPreviewBoundKey = null;
    state.csvCommit = null;
    render();
  });

  const csvIdem = document.getElementById("csv-idem-key") as HTMLInputElement | null;
  csvIdem?.addEventListener("input", () => {
    state.csvIdempotencyKey = csvIdem.value;
  });

  document.getElementById("btn-fill-sample-csv")?.addEventListener("click", async () => {
    if (!wid) return;
    const reqSessionGen = sessionStore.getGeneration();
    const myCsvOp = ++csvOpGen;
    const targetWid = wid;
    const targetTab = state.detailTab;
    const slug = state.detail?.events[0]?.slug ?? "tiec-chinh";
    const sampleCsv = [
      "display_name,salutation,party_size_limit,event_slugs",
      `Nguyễn Văn Mẫu A,Thân mời,2,${slug}`,
      `Trần Thị Mẫu B,Kính mời,3,${slug}`,
      `Lê Hoàng Mẫu C,Thân mời,1,${slug}`,
    ].join("\n");
    const isStillValid = () =>
      myCsvOp === csvOpGen &&
      reqSessionGen === sessionStore.getGeneration() &&
      state.selectedWeddingId === targetWid &&
      state.detailTab === targetTab;

    const prepared = await readCsvFileGuarded(
      async () => sampleCsv,
      sha256ShortHex,
      targetWid,
      isStillValid,
    );
    if (!prepared) return;
    state.csvText = prepared.csvText;
    state.csvIdempotencyKey = prepared.idempotencyKey;
    state.csvPreview = null;
    state.csvPreviewBoundKey = null;
    state.csvCommit = null;
    render();
  });

  document.getElementById("csv-file-input")?.addEventListener("change", async (e) => {
    if (!wid) return;
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    const reqSessionGen = sessionStore.getGeneration();
    const myCsvOp = ++csvOpGen;
    const targetWid = wid;
    const targetTab = state.detailTab;
    const isStillValid = () =>
      myCsvOp === csvOpGen &&
      reqSessionGen === sessionStore.getGeneration() &&
      state.selectedWeddingId === targetWid &&
      state.detailTab === targetTab;

    const prepared = await readCsvFileGuarded(
      () => file.text(),
      sha256ShortHex,
      targetWid,
      isStillValid,
    );
    if (!prepared) return;
    state.csvText = prepared.csvText;
    state.csvIdempotencyKey = prepared.idempotencyKey;
    state.csvPreview = null;
    state.csvPreviewBoundKey = null;
    state.csvCommit = null;
    render();
  });

  document.getElementById("btn-regen-idem")?.addEventListener("click", () => {
    state.csvIdempotencyKey = `admin-${crypto.randomUUID().slice(0, 12)}`;
    render();
  });

  document.getElementById("btn-csv-preview")?.addEventListener("click", async () => {
    if (!wid || !state.csvText.trim() || state.csvLoading) {
      if (!state.csvText.trim()) showToast("err", "Vui lòng nhập hoặc tải file CSV trước.");
      return;
    }
    const reqSessionGen = sessionStore.getGeneration();
    const targetWid = wid;
    const targetTab = state.detailTab;
    const csvSnapshot = state.csvText;
    const strategySnapshot = state.csvDuplicateStrategy;
    const existingIdem = state.csvIdempotencyKey;
    const isStillValid = () =>
      reqSessionGen === sessionStore.getGeneration() &&
      state.selectedWeddingId === targetWid &&
      state.detailTab === targetTab &&
      state.csvText === csvSnapshot &&
      state.csvDuplicateStrategy === strategySnapshot;

    state.csvLoading = true;
    render();
    try {
      const computedIdem =
        existingIdem.trim() || `admin-${await sha256ShortHex(`${targetWid}::${csvSnapshot.trim()}`)}`;
      if (!isStillValid()) return;
      const previewRes = await adminApi.previewCsv(targetWid, csvSnapshot, {
        expectedSessionGen: reqSessionGen,
      });
      if (!isStillValid()) return;
      state.csvIdempotencyKey = computedIdem;
      state.csvPreview = previewRes;
      state.csvPreviewBoundKey = buildCsvPreviewBindingKey(targetWid, csvSnapshot, strategySnapshot);
    } catch (err) {
      if (err instanceof ApiError && err.isAborted) return;
      if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== targetWid) return;
      showToast("err", formatApiErrorVi(err));
    } finally {
      if (reqSessionGen === sessionStore.getGeneration() && state.selectedWeddingId === targetWid) {
        state.csvLoading = false;
        render();
      }
    }
  });

  document.getElementById("btn-csv-commit")?.addEventListener("click", async () => {
    if (!wid || !state.csvText.trim() || state.csvLoading) return;
    const targetWid = wid;
    const targetTab = state.detailTab;
    const csvSnapshot = state.csvText;
    const strategySnapshot = state.csvDuplicateStrategy;
    const existingIdem = state.csvIdempotencyKey;
    const expectedKey = buildCsvPreviewBindingKey(targetWid, csvSnapshot, strategySnapshot);
    if (!state.csvPreview || state.csvPreviewBoundKey !== expectedKey || state.csvPreview.errorCount > 0) {
      showToast("err", "Dữ liệu CSV hoặc chiến lược vừa thay đổi — vui lòng Xem trước lại trước khi Cam kết.");
      return;
    }

    const reqSessionGen = sessionStore.getGeneration();
    const isStillValid = () =>
      reqSessionGen === sessionStore.getGeneration() &&
      state.selectedWeddingId === targetWid &&
      state.detailTab === targetTab &&
      state.csvText === csvSnapshot &&
      state.csvDuplicateStrategy === strategySnapshot;

    state.csvLoading = true;
    render();
    try {
      const outcome = await executeCsvCommitGuarded(
        {
          weddingId: targetWid,
          csvSnapshot,
          existingIdempotencyKey: existingIdem,
          strategy: strategySnapshot,
        },
        sha256ShortHex,
        (idemKey) =>
          adminApi.commitCsv(
            targetWid,
            {
              csv: csvSnapshot,
              idempotencyKey: idemKey,
              duplicateStrategy: strategySnapshot,
            },
            { expectedSessionGen: reqSessionGen },
          ),
        isStillValid,
      );
      if (!outcome) return;
      state.csvIdempotencyKey = outcome.idempotencyKey;
      state.csvCommit = outcome.result;
      showToast(
        "ok",
        outcome.result.idempotentReplay
          ? "Gửi lặp an toàn — không tạo trùng khách!"
          : `Đã import ${outcome.result.invites.length} khách & tạo link riêng!`,
      );
      await loadTabData(targetWid, "import");
    } catch (err) {
      if (err instanceof ApiError && err.isAborted) return;
      if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== targetWid) return;
      showToast("err", formatApiErrorVi(err));
    } finally {
      if (reqSessionGen === sessionStore.getGeneration() && state.selectedWeddingId === targetWid) {
        state.csvLoading = false;
        render();
      }
    }
  });

  const shareTpl = document.getElementById("share-template") as HTMLTextAreaElement | null;
  shareTpl?.addEventListener("input", () => {
    state.shareTemplate = shareTpl.value;
  });

  // P0-2 & P1 FIX: Paginate ALL guest pages (>50 guests) & chunk /deliveries/preview by 50,
  // stopping immediately before the next page/chunk if session, wedding, or tab changes!
  document.getElementById("btn-generate-bulk-share")?.addEventListener("click", async () => {
    if (!wid || state.deliveryLoading) return;
    const reqSessionGen = sessionStore.getGeneration();
    const targetWid = wid;
    const targetTab = state.detailTab;
    const templateSnapshot = state.shareTemplate;
    const shouldAbort = () =>
      reqSessionGen !== sessionStore.getGeneration() ||
      state.selectedWeddingId !== targetWid ||
      state.detailTab !== targetTab;

    state.deliveryLoading = true;
    render();
    try {
      const { inviteIds } = await adminApi.listAllActiveInviteIds(targetWid, {
        expectedSessionGen: reqSessionGen,
        shouldAbort,
      });
      if (shouldAbort()) return;
      if (inviteIds.length === 0) {
        showToast("err", "Không có khách nào đang có link mời hợp lệ.");
        return;
      }
      const res = await adminApi.previewDeliveries(targetWid, inviteIds, templateSnapshot, {
        expectedSessionGen: reqSessionGen,
        shouldAbort,
      });
      if (shouldAbort()) return;
      state.deliveryPreviews = res.previews;
      showToast("ok", `Đã tạo đủ ${res.previews.length} lời mời trên toàn bộ các trang khách.`);
    } catch (err) {
      if (err instanceof ApiError && err.isAborted) return;
      if (shouldAbort()) return;
      showToast("err", formatApiErrorVi(err));
    } finally {
      if (!shouldAbort()) {
        state.deliveryLoading = false;
        render();
      }
    }
  });

  document.getElementById("btn-copy-all-shares")?.addEventListener("click", () => {
    const combined = state.deliveryPreviews
      .map((p) => `[${p.displayName}]\n${p.messageText}`)
      .join("\n\n---\n\n");
    void copyTextSafe(combined, `${state.deliveryPreviews.length} lời mời`);
  });

  document.querySelectorAll<HTMLElement>("[data-copy-share-idx]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const item = state.deliveryPreviews[Number(btn.dataset.copyShareIdx)];
      if (item) void copyTextSafe(item.messageText, `lời mời cho ${item.displayName}`);
    });
  });

  document.querySelectorAll<HTMLElement>("[data-mark-shared-idx]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!wid) return;
      const reqSessionGen = sessionStore.getGeneration();
      const targetWid = wid;
      const item = state.deliveryPreviews[Number(btn.dataset.markSharedIdx)];
      if (!item) return;
      try {
        await adminApi.markSharedManually(targetWid, {
          inviteId: item.inviteId,
          idempotencyKey: `share-${item.inviteId}`,
          messagePreview: item.messageText.slice(0, 500),
        });
        if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== targetWid) return;
        showToast("ok", `Đã đánh dấu chia sẻ thủ công cho ${item.displayName}`);
        await loadTabData(targetWid, "import");
      } catch (err) {
        if (reqSessionGen !== sessionStore.getGeneration()) return;
        showToast("err", formatApiErrorVi(err));
      }
    });
  });

  // Guests tab actions
  document.getElementById("btn-guests-prev")?.addEventListener("click", () => {
    if (wid && state.guestsPage > 1) {
      state.guestsPage--;
      void loadTabData(wid, "guests");
    }
  });
  document.getElementById("btn-guests-next")?.addEventListener("click", () => {
    if (wid) {
      state.guestsPage++;
      void loadTabData(wid, "guests");
    }
  });

  document.querySelectorAll<HTMLElement>("[data-reveal-invite]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!wid) return;
      const reqSessionGen = sessionStore.getGeneration();
      const targetWid = wid;
      const inviteId = btn.dataset.revealInvite!;
      const guestName = btn.dataset.guestName ?? "Khách mời";
      try {
        const res = await adminApi.inviteAction(targetWid, { action: "reveal_link", inviteId });
        if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== targetWid) return;
        if (res.invite) {
          state.revealedLinkModal = {
            inviteId: res.invite.inviteId,
            inviteUrl: res.invite.inviteUrl,
            guestName,
          };
          render();
        }
      } catch (err) {
        if (reqSessionGen !== sessionStore.getGeneration()) return;
        showToast("err", formatApiErrorVi(err));
      }
    });
  });

  document.querySelectorAll<HTMLElement>("[data-reissue-guest]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!wid) return;
      const reqSessionGen = sessionStore.getGeneration();
      const targetWid = wid;
      try {
        await adminApi.inviteAction(targetWid, { action: "reissue", guestId: btn.dataset.reissueGuest! });
        if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== targetWid) return;
        showToast("ok", "Đã xoay link mời mới (link cũ bị thu hồi, RSVP vẫn giữ nguyên).");
        await loadTabData(targetWid, "guests");
      } catch (err) {
        if (reqSessionGen !== sessionStore.getGeneration()) return;
        showToast("err", formatApiErrorVi(err));
      }
    });
  });

  document.querySelectorAll<HTMLElement>("[data-issue-guest]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!wid) return;
      const reqSessionGen = sessionStore.getGeneration();
      const targetWid = wid;
      try {
        await adminApi.inviteAction(targetWid, { action: "issue", guestId: btn.dataset.issueGuest! });
        if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== targetWid) return;
        showToast("ok", "Đã cấp link mời mới!");
        await loadTabData(targetWid, "guests");
      } catch (err) {
        if (reqSessionGen !== sessionStore.getGeneration()) return;
        showToast("err", formatApiErrorVi(err));
      }
    });
  });

  document.querySelectorAll<HTMLElement>("[data-revoke-invite]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!wid) return;
      const reqSessionGen = sessionStore.getGeneration();
      const targetWid = wid;
      try {
        await adminApi.inviteAction(targetWid, { action: "revoke", inviteId: btn.dataset.revokeInvite! });
        if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== targetWid) return;
        showToast("ok", "Đã thu hồi link mời.");
        await loadTabData(targetWid, "guests");
      } catch (err) {
        if (reqSessionGen !== sessionStore.getGeneration()) return;
        showToast("err", formatApiErrorVi(err));
      }
    });
  });

  // Responses & CSV Export
  document.querySelectorAll<HTMLElement>("[data-export-csv]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      if (!wid) return;
      const reqSessionGen = sessionStore.getGeneration();
      const type = btn.dataset.exportCsv as "guests" | "rsvps" | "wishes";
      try {
        const { blob, filename } = await adminApi.downloadCsvExport(wid, type);
        if (reqSessionGen !== sessionStore.getGeneration()) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        showToast("ok", `Đã tải xuống ${filename}`);
      } catch (err) {
        if (reqSessionGen !== sessionStore.getGeneration()) return;
        showToast("err", formatApiErrorVi(err));
      }
    });
  });

  // Extra modals
  document.getElementById("btn-close-preview")?.addEventListener("click", () => {
    state.previewDtoModal = null;
    render();
  });
  document.getElementById("btn-close-reveal")?.addEventListener("click", () => {
    state.revealedLinkModal = null;
    render();
  });
  document.getElementById("btn-copy-revealed-link")?.addEventListener("click", () => {
    if (state.revealedLinkModal) {
      void copyTextSafe(state.revealedLinkModal.inviteUrl, "link mời");
    }
  });
}

render();
