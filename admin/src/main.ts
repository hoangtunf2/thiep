import "./styles.css";
import { ApiError, adminApi, getApiBaseUrl, sessionStore, sha256ShortHex } from "./api";
import { icons } from "./icons";
import {
  aggregateDashboardMetrics,
  buildCsvPreviewBindingKey,
  computeResponseMetrics,
  executeCsvCommitGuarded,
  executePublishWeddingGuarded,
  readCsvFileGuarded,
  shouldShowRsvpPagination,
  type DashboardMetricsResult,
  type SaveDraftOutcome,
} from "./app-helpers";
import {
  buildGoogleMapsUrl,
  esc,
  formatApiErrorVi,
  formatRemaining,
  formatRoleVi,
  formatVnDateShort,
  formatVnDatetime,
  isExampleTemplateUrl,
  isoToVnDatetimeLocal,
  isWeddingLockedForEdit,
  lifecycleBadge,
  slugify,
  vnDatetimeLocalToIso,
} from "./format";
import {
  DEFAULT_TEMPLATE_ID,
  DEFAULT_TEMPLATE_VERSION,
  REGISTERED_TEMPLATES,
  defaultVersionForTemplateId,
  hasGuestRendererForTemplate,
  resolveRegisteredTemplateInput,
  validateTemplateLinkAction,
  type RegisteredTemplateEntry,
} from "./template-registry";
import {
  EditorUndoStack,
  clampNumber,
  createEmptyVisualOverrides,
  getEditableSchemaForTemplate,
  mapRotatedDragDelta,
  parseOptionalMusicFromTheme,
  parseVisualOverridesFromTheme,
  type EditorFontChoice,
  type EditorHistorySnapshot,
  type EditorTextAlign,
  type ImageSlotKey,
  type OptionalMusicConfig,
  type TextSlotKey,
  type VisualOverridesPayload,
} from "./editor-schema";
import { applyEditorPreviewStyles, renderVisualEditorTab } from "./editor-view";
import { prepareImageFileForUpload } from "./image-compress";
import { MediaBlobHydrator } from "./media-hydrator";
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

type DetailTab = "couple" | "schedule" | "appearance" | "editor" | "guests" | "expiry" | "responses";
type ResponseSubTab = "attending" | "declined" | "maybe" | "wishes";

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
  templateVersion: string;
  retentionDays: string;
}

interface EditWeddingDraft {
  title: string;
  timezone: string;
  brideName: string;
  groomName: string;
  brideParents: string;
  groomParents: string;
  story: string;
  templateId: string;
  templateVersion: string;
  accent: string;
  background: string;
  publicGuestbook: boolean;
  visualOverrides: VisualOverridesPayload;
  optionalMusic: OptionalMusicConfig;
}

interface CreateUserFormDraft {
  email: string;
  displayName: string;
  password: string;
  showPassword: boolean;
  role: StudioRole;
  confirmed: boolean;
}

interface AppState {
  user: AdminUser | null;
  sessionExpiresAt: string | null;
  loginError: string | null;
  loginLoading: boolean;
  loginShowPassword: boolean;

  view: "dashboard" | "detail" | "users" | "templates";
  weddings: WeddingListItem[];
  weddingsLoading: boolean;
  weddingsError: string | null;
  dashboardMetrics: DashboardMetricsResult;
  searchQuery: string;
  statusFilter: "all" | WeddingLifecycleState;

  templateLinkInput: string;
  templateLinkError: string | null;
  resolvedTemplate: RegisteredTemplateEntry | null;
  attachTargetWeddingId: string;
  attachingTemplate: boolean;

  showCreateModal: boolean;
  createLoading: boolean;
  createError: string | null;
  createForm: CreateWeddingFormDraft;

  userForm: CreateUserFormDraft;
  userCreateLoading: boolean;
  userCreateError: string | null;
  userCreateSuccess: AdminUser | null;

  selectedWeddingId: string | null;
  detailTab: DetailTab;
  detail: WeddingDetailResponse | null;
  detailLoading: boolean;
  detailError: string | null;
  editDraft: EditWeddingDraft | null;
  hasUnsavedChanges: boolean;
  draftMutationVersion: number;
  savingDraft: boolean;
  publishingWedding: boolean;

  // E1 Visual Editor UI state
  editorSectionId: string;
  editorSlotKey: TextSlotKey | ImageSlotKey | null;
  editorPreviewWidth: 360 | 390 | 430;
  editorAddingMedia: boolean;
  editorUploadingFile: boolean;
  editorUploadingAudio: boolean;
  editorUploadPreviewUrl: string | null;

  // Expiry tab live preview state
  extendDaysDraft: number;
  exactVnDatetimeDraft: string;
  confirmShortenChecked: boolean;

  previewDtoModal: Record<string, unknown> | null;
  revealedLinkModal: { inviteId: string; inviteUrl: string; guestName: string } | null;

  guestsData: GuestsResponse | null;
  guestsPage: number;
  guestsLoading: boolean;
  manualGuestLoading: boolean;

  rsvpsData: RsvpsResponse | null;
  rsvpsPage: number;
  wishesData: WishesResponse | null;
  wishesPage: number;
  responsesGuestTotal: number | null;
  responseSubTab: ResponseSubTab;
  exportTypeSelected: "guests" | "rsvps" | "wishes";
  responsesLoading: boolean;

  csvText: string;
  csvFileName: string;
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
    templateId: DEFAULT_TEMPLATE_ID,
    templateVersion: DEFAULT_TEMPLATE_VERSION,
    retentionDays: "365",
  };
}

function emptyUserForm(): CreateUserFormDraft {
  return {
    email: "",
    displayName: "",
    password: "",
    showPassword: false,
    role: "couple_viewer",
    confirmed: false,
  };
}

function draftFromDetail(detail: WeddingDetailResponse): EditWeddingDraft {
  const w = detail.wedding;
  return {
    title: w.title,
    timezone: w.timezone,
    brideName: w.brideName,
    groomName: w.groomName,
    brideParents: w.draftContent?.brideParents ?? "",
    groomParents: w.draftContent?.groomParents ?? "",
    story: w.draftContent?.story ?? "",
    templateId: w.templateId,
    templateVersion: w.templateVersion || defaultVersionForTemplateId(w.templateId),
    accent: typeof w.theme?.accent === "string" ? w.theme.accent : "#9F2B48",
    background: typeof w.theme?.background === "string" ? w.theme.background : "#FAF6F1",
    publicGuestbook: Boolean(w.draftContent?.publicGuestbook),
    visualOverrides: parseVisualOverridesFromTheme(
      w.theme,
      w.templateId,
      w.templateVersion || defaultVersionForTemplateId(w.templateId),
    ),
    optionalMusic: parseOptionalMusicFromTheme(w.theme),
  };
}

function initialState(): AppState {
  return {
    user: null,
    sessionExpiresAt: null,
    loginError: null,
    loginLoading: false,
    loginShowPassword: false,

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

    templateLinkInput: "",
    templateLinkError: null,
    resolvedTemplate: null,
    attachTargetWeddingId: "",
    attachingTemplate: false,

    showCreateModal: false,
    createLoading: false,
    createError: null,
    createForm: emptyCreateForm(),

    userForm: emptyUserForm(),
    userCreateLoading: false,
    userCreateError: null,
    userCreateSuccess: null,

    selectedWeddingId: null,
    detailTab: "couple",
    detail: null,
    detailLoading: false,
    detailError: null,
    editDraft: null,
    hasUnsavedChanges: false,
    draftMutationVersion: 0,
    savingDraft: false,
    publishingWedding: false,

    editorSectionId: "hero",
    editorSlotKey: "hero.groom",
    editorPreviewWidth: 390,
    editorAddingMedia: false,
    editorUploadingFile: false,
    editorUploadingAudio: false,
    editorUploadPreviewUrl: null,

    extendDaysDraft: 7,
    exactVnDatetimeDraft: "",
    confirmShortenChecked: false,

    previewDtoModal: null,
    revealedLinkModal: null,

    guestsData: null,
    guestsPage: 1,
    guestsLoading: false,
    manualGuestLoading: false,

    rsvpsData: null,
    rsvpsPage: 1,
    wishesData: null,
    wishesPage: 1,
    responsesGuestTotal: null,
    responseSubTab: "attending",
    exportTypeSelected: "rsvps",
    responsesLoading: false,

    csvText: "",
    csvFileName: "",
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

// Request generation counters & active AbortControllers
let dashboardReqGen = 0;
let detailReqGen = 0;
let tabReqGen = 0;
let csvOpGen = 0;
let editorUploadOpGen = 0;
const editorUndoStack = new EditorUndoStack();
const editorMediaHydrator = new MediaBlobHydrator();
let activeEditorPasteHandler: ((e: ClipboardEvent) => void) | null = null;
let dashboardAbort: AbortController | null = null;
let detailAbort: AbortController | null = null;
let tabAbort: AbortController | null = null;

function clearEditorUploadPreview(): void {
  if (state.editorUploadPreviewUrl) {
    URL.revokeObjectURL(state.editorUploadPreviewUrl);
    state.editorUploadPreviewUrl = null;
  }
}

function clearEditorMediaBlobUrls(): void {
  editorMediaHydrator.reset();
}

function hydrateEditorMediaBlobs(detail: WeddingDetailResponse): void {
  const targetWid = detail.wedding.id;
  const reqSessionGen = sessionStore.getGeneration();
  const managedIds = detail.media
    .filter((m) => m.visibility === "public" && m.url.includes("/api/v1/public/media/"))
    .map((m) => m.id);
  if (managedIds.length === 0) return;

  void editorMediaHydrator.hydrate({
    sessionGen: reqSessionGen,
    weddingId: targetWid,
    mediaIds: managedIds,
    fetchBlob: (wId, mId) =>
      adminApi.fetchAdminMediaBlob(wId, mId, { expectedSessionGen: reqSessionGen }),
    isStillActive: () =>
      reqSessionGen === sessionStore.getGeneration() && state.selectedWeddingId === targetWid,
    onStateChanged: () => {
      if (state.detailTab === "editor" && state.selectedWeddingId === targetWid) {
        render();
      }
    },
  });
}

function abortAllInFlight(): void {
  dashboardReqGen += 1;
  detailReqGen += 1;
  tabReqGen += 1;
  csvOpGen += 1;
  editorUploadOpGen += 1;
  clearEditorUploadPreview();
  clearEditorMediaBlobUrls();
  state.editorUploadingFile = false;
  dashboardAbort?.abort();
  detailAbort?.abort();
  tabAbort?.abort();
  dashboardAbort = null;
  detailAbort = null;
  tabAbort = null;
}

function resetWeddingScopedState(): void {
  csvOpGen += 1;
  editorUploadOpGen += 1;
  clearEditorUploadPreview();
  clearEditorMediaBlobUrls();
  editorUndoStack.clear();
  state.detail = null;
  state.detailError = null;
  state.editDraft = null;
  state.hasUnsavedChanges = false;
  state.draftMutationVersion += 1;
  state.savingDraft = false;
  state.publishingWedding = false;
  state.editorSectionId = "hero";
  state.editorSlotKey = "hero.groom";
  state.editorAddingMedia = false;
  state.editorUploadingFile = false;
  state.editorUploadingAudio = false;
  state.extendDaysDraft = 7;
  state.exactVnDatetimeDraft = "";
  state.confirmShortenChecked = false;
  state.previewDtoModal = null;
  state.revealedLinkModal = null;
  state.guestsData = null;
  state.guestsPage = 1;
  state.guestsLoading = false;
  state.rsvpsData = null;
  state.rsvpsPage = 1;
  state.wishesData = null;
  state.wishesPage = 1;
  state.responsesGuestTotal = null;
  state.responseSubTab = "attending";
  state.responsesLoading = false;
  state.csvText = "";
  state.csvFileName = "";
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

function confirmLeaveIfUnsaved(): boolean {
  if (!state.hasUnsavedChanges) return true;
  return window.confirm(
    "Bạn có thay đổi chưa lưu trên thiệp này. Bạn có chắc muốn rời khỏi mà không lưu không?",
  );
}

window.addEventListener("beforeunload", (e) => {
  if (state.hasUnsavedChanges) {
    e.preventDefault();
    e.returnValue = "";
  }
});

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

async function openWeddingDetail(
  weddingId: string,
  tab: DetailTab = "couple",
  opts?: { preserveDirtyDraft?: boolean },
): Promise<void> {
  const reqSessionGen = sessionStore.getGeneration();
  const reqGen = ++detailReqGen;
  detailAbort?.abort();
  tabAbort?.abort();
  detailAbort = new AbortController();
  const signal = detailAbort.signal;

  const isSwitchingWedding = state.selectedWeddingId !== weddingId;
  const loadDraftVersion = state.draftMutationVersion;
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
    const keepCurrentDraft =
      Boolean(opts?.preserveDirtyDraft) ||
      (!isSwitchingWedding &&
        state.editDraft !== null &&
        (state.hasUnsavedChanges || state.draftMutationVersion !== loadDraftVersion));

    state.detail = detail;
    if (!keepCurrentDraft) {
      state.editDraft = draftFromDetail(detail);
      state.hasUnsavedChanges = false;
    }
    state.exactVnDatetimeDraft = isoToVnDatetimeLocal(detail.wedding.expiresAt);
    state.confirmShortenChecked = false;
    state.detailLoading = false;
    hydrateEditorMediaBlobs(detail);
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

  if (tab === "guests") {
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
      const [r, w, g] = await Promise.all([
        adminApi.listRsvps(weddingId, state.rsvpsPage, 25, signal),
        adminApi.listWishes(weddingId, state.wishesPage, 25, signal),
        adminApi.listGuests(weddingId, 1, 1, signal),
      ]);
      if (isStale()) return;
      state.rsvpsData = r;
      state.wishesData = w;
      state.responsesGuestTotal = g.total;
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
    showToast("err", "Trình duyệt chặn sao chép tự động — hãy chọn và copy thủ công.");
  }
}

function downloadSampleCsvFile(eventSlug: string): void {
  const csv = [
    "display_name,salutation,party_size_limit,event_slugs",
    `Nguyễn Văn An,Thân mời,2,${eventSlug}`,
    `Trần Thị Bình,Kính mời,3,${eventSlug}`,
    `Lê Hoàng Cường,Thân mời,1,${eventSlug}`,
  ].join("\r\n");
  const blob = new Blob([`\uFEFF${csv}`], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "danh-sach-khach-mau.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/* =========================== RENDER VIEWS =========================== */

function renderLogin(): string {
  return `
    <div class="login-wrap">
      <aside class="login-hero">
        <div class="login-hero-brand">
          <span class="brand-mark">${icons.rings(20)}</span>
          <div>
            <div class="brand-title">Quản Trị Thiệp Cưới</div>
            <div class="brand-sub">Không gian làm việc cho Studio</div>
          </div>
        </div>
        <div>
          <h2>Quản lý thiệp cưới, khách mời và phản hồi trên một màn hình.</h2>
          <p>Tạo thiệp nhanh cho từng cặp đôi, nhập danh sách khách từ Excel/CSV, theo dõi thời hạn thiệp và tổng hợp xác nhận tham dự rõ ràng.</p>
          <ul class="login-feature-list">
            <li>${icons.calendar()} <span>Sắp xếp thông tin hai họ, lịch cưới &amp; chỉ đường gọn gàng</span></li>
            <li>${icons.clock()} <span>Theo dõi hạn thiệp và gia hạn nhanh chỉ với 1 chạm</span></li>
            <li>${icons.heart()} <span>Tổng hợp xác nhận tham dự &amp; lời chúc, xuất danh sách nhanh</span></li>
          </ul>
        </div>
        <div class="muted" style="color:#94a3b8">Môi trường thử nghiệm — chưa gửi thật</div>
      </aside>
      <div class="login-panel">
        <div class="login-card">
          <span class="env-pill" style="margin-bottom:12px">${icons.sparkles()} Môi trường thử nghiệm — chưa gửi thật</span>
          <h1>Đăng nhập</h1>
          <p class="muted" style="margin-top:0;margin-bottom:18px">Dùng tài khoản studio được cấp để quản lý thiệp cưới.</p>
          ${state.loginError ? `<div class="banner banner-danger" role="alert">${esc(state.loginError)}</div>` : ""}
          <form id="login-form">
            <div class="field">
              <label for="login-email">Email</label>
              <input id="login-email" class="input" type="email" required autocomplete="username" placeholder="ten-tai-khoan@example.invalid" />
            </div>
            <div class="field">
              <label for="login-password">Mật khẩu</label>
              <div class="input-with-action">
                <input id="login-password" class="input" type="${state.loginShowPassword ? "text" : "password"}" required autocomplete="current-password" placeholder="Nhập mật khẩu" />
                <button type="button" class="input-icon-btn" id="btn-toggle-login-pw" aria-label="${state.loginShowPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}" title="${state.loginShowPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}">
                  ${state.loginShowPassword ? icons.eyeOff() : icons.eye()}
                </button>
              </div>
            </div>
            <button class="btn btn-primary w-full" type="submit" ${state.loginLoading ? "disabled" : ""}>
              ${state.loginLoading ? "Đang đăng nhập..." : "Đăng nhập"}
            </button>
          </form>
          <details class="advanced-box">
            <summary>Thông tin kỹ thuật (nâng cao)</summary>
            <div class="muted">
              <div><strong>Máy chủ dữ liệu:</strong> <span class="mono">${esc(getApiBaseUrl())}</span></div>
              <div style="margin-top:4px">Phiên đăng nhập chỉ lưu tạm trong bộ nhớ trình duyệt (không lưu ổ đĩa), tự xóa khi đóng tab hoặc đăng xuất.</div>
            </div>
          </details>
        </div>
      </div>
    </div>
  `;
}

function renderSidebar(): string {
  const u = state.user!;
  return `
    <aside class="sidebar" aria-label="Điều hướng chính">
      <button type="button" class="sidebar-brand" id="nav-brand" title="Về Tổng quan">
        <span class="brand-mark">${icons.rings(18)}</span>
        <div>
          <div class="brand-title">Quản Trị Thiệp</div>
          <div class="brand-sub">Studio Console</div>
        </div>
      </button>

      <nav class="sidebar-nav">
        <div class="nav-section-label">Danh mục</div>
        <button type="button" class="nav-item ${state.view === "dashboard" ? "active" : ""}" id="nav-side-dashboard">
          ${icons.dashboard()} <span>Tổng quan</span>
        </button>
        <button type="button" class="nav-item ${state.view === "detail" ? "active" : ""}" id="nav-side-weddings">
          ${icons.rings(16)} <span>Thiệp cưới</span>
        </button>
        <button type="button" class="nav-item ${state.view === "templates" ? "active" : ""}" id="btn-nav-templates">
          ${icons.palette()} <span>Liên kết mẫu thiệp</span>
        </button>
        ${
          u.role === "studio_admin"
            ? `<button type="button" class="nav-item ${state.view === "users" ? "active" : ""}" id="btn-nav-users">
                ${icons.users()} <span>Tạo tài khoản</span>
              </button>`
            : ""
        }
      </nav>

      <div class="sidebar-footer">
        <div class="user-card">
          <div class="user-card-name">${esc(u.displayName)}</div>
          <div class="user-card-role">${esc(formatRoleVi(u.role))}</div>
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
  const isDetail = state.view === "detail" && state.detail;
  const heading =
    state.view === "users"
      ? "Tạo tài khoản"
      : state.view === "templates"
        ? "Liên kết mẫu thiệp"
        : "Tổng quan";

  return `
    <header class="topbar">
      <div class="topbar-title-group">
        ${
          isDetail
            ? `
              <nav class="breadcrumb" aria-label="Đường dẫn">
                <button type="button" class="breadcrumb-link" id="btn-back-dashboard">
                  ${icons.arrowLeft()} <span>Thiệp cưới</span>
                </button>
                <span class="breadcrumb-sep">/</span>
                <span class="breadcrumb-current">${esc(state.detail!.wedding.title)}</span>
              </nav>
            `
            : `<h1 class="topbar-heading">${esc(heading)}</h1>`
        }
        <span class="env-pill">${icons.sparkles()} Thử nghiệm — chưa gửi thật</span>
      </div>
      <div class="topbar-right">
        ${
          u.role === "studio_admin"
            ? `<button type="button" class="btn btn-sm mobile-only" id="btn-mobile-users">${icons.users()} <span>Tạo tài khoản</span></button>`
            : ""
        }
        <button type="button" class="btn btn-sm mobile-only" id="btn-mobile-logout">${icons.logout()} <span>Đăng xuất</span></button>
      </div>
    </header>
  `;
}

function renderDashboard(): string {
  const q = state.searchQuery.trim().toLowerCase();
  const filtered = state.weddings.filter((w) => {
    if (state.statusFilter !== "all" && w.lifecycleState !== state.statusFilter) return false;
    if (!q) return true;
    return (
      w.title.toLowerCase().includes(q) ||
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
      ? "Đang tổng hợp số liệu..."
      : m.status === "error"
        ? `Không tải được ${m.failedWeddings}/${m.eligibleWeddings} thiệp`
        : `Trên ${m.countedWeddings} thiệp đang lưu`;

  return `
    <div class="kpi-strip" aria-label="Tổng quan nhanh">
      <div class="kpi-cell">
        <div class="kpi-cell-head">
          <span class="kpi-cell-label">Đang hoạt động</span>
          <span class="kpi-cell-icon">${icons.rings(16)}</span>
        </div>
        <div class="kpi-cell-val">${activeCount}</div>
        <div class="kpi-cell-sub">${state.weddings.length} thiệp · ${draftCount} nháp</div>
      </div>
      <button type="button" class="kpi-cell kpi-cell-btn ${expiringCount > 0 ? "kpi-warn" : ""}" id="btn-kpi-expiring" title="Lọc nhanh thiệp sắp hết hạn">
        <div class="kpi-cell-head">
          <span class="kpi-cell-label">Sắp hết hạn</span>
          <span class="kpi-cell-icon">${icons.clock()}</span>
        </div>
        <div class="kpi-cell-val">${expiringCount}</div>
        <div class="kpi-cell-sub">Còn ≤ 3 ngày · Bấm để lọc</div>
      </button>
      <div class="kpi-cell">
        <div class="kpi-cell-head">
          <span class="kpi-cell-label">Khách mời</span>
          <span class="kpi-cell-icon">${icons.users()}</span>
        </div>
        <div class="kpi-cell-val">${esc(guestsValueText)}</div>
        <div class="kpi-cell-sub">${esc(metricScopeSub)}</div>
      </div>
      <div class="kpi-cell">
        <div class="kpi-cell-head">
          <span class="kpi-cell-label">Xác nhận tham dự</span>
          <span class="kpi-cell-icon">${icons.heart()}</span>
        </div>
        <div class="kpi-cell-val">${esc(rsvpsValueText)}</div>
        <div class="kpi-cell-sub">${esc(metricScopeSub)}</div>
      </div>
    </div>

    ${
      expiringCount > 0
        ? `<div class="banner banner-warn">Có <strong>${expiringCount}</strong> thiệp sắp hết hạn hoặc đã quá hạn. Hãy mở thiệp để gia hạn kịp thời nếu cặp đôi cần dùng thêm.</div>`
        : ""
    }

    <div class="card">
      <div class="toolbar">
        <div class="toolbar-search-row">
          <input id="dash-search" class="input" style="max-width:340px" type="search" placeholder="Tìm theo tên cặp đôi hoặc tiêu đề thiệp..." value="${esc(state.searchQuery)}" />
          <select id="dash-status-filter" class="select" style="max-width:220px" aria-label="Lọc trạng thái thiệp">
            <option value="all" ${state.statusFilter === "all" ? "selected" : ""}>Tất cả trạng thái</option>
            <option value="active" ${state.statusFilter === "active" ? "selected" : ""}>Đang hoạt động</option>
            <option value="expiring_soon" ${state.statusFilter === "expiring_soon" ? "selected" : ""}>Sắp hết hạn</option>
            <option value="draft" ${state.statusFilter === "draft" ? "selected" : ""}>Bản nháp</option>
            <option value="expired_pending_cleanup" ${state.statusFilter === "expired_pending_cleanup" ? "selected" : ""}>Hết hạn (chờ dọn)</option>
            <option value="archived" ${state.statusFilter === "archived" ? "selected" : ""}>Đã lưu trữ</option>
            <option value="purged" ${state.statusFilter === "purged" ? "selected" : ""}>Đã dọn dữ liệu</option>
          </select>
        </div>
        <div class="actions-row">
          <button class="btn" id="btn-refresh-dashboard">${icons.refresh()} <span>Làm mới</span></button>
          ${canCreate ? `<button class="btn btn-primary" id="btn-open-create">${icons.plus()} <span>Tạo thiệp</span></button>` : ""}
        </div>
      </div>

      ${state.weddingsError ? `<div class="banner banner-danger">${esc(state.weddingsError)}</div>` : ""}
      ${
        state.weddingsLoading
          ? `<div class="loading-box"><div class="spinner"></div><span>Đang tải danh sách thiệp cưới...</span></div>`
          : filtered.length === 0
            ? `<div class="empty-state">Chưa có thiệp nào phù hợp. Bấm <strong>+ Tạo thiệp</strong> để bắt đầu tạo thiệp mới cho cặp đôi.</div>`
            : `
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Cặp đôi &amp; Tiêu đề</th>
                      <th>Ngày tạo</th>
                      <th>Trạng thái</th>
                      <th>Hết hạn</th>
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
                              <strong>${esc(w.brideName)} &amp; ${esc(w.groomName)}</strong>
                              <div class="muted">${esc(w.title)}</div>
                            </td>
                            <td>${esc(formatVnDateShort(w.createdAt))}</td>
                            <td><span class="badge ${b.cls}">${esc(b.label)}</span></td>
                            <td>
                              <div>${esc(formatRemaining(w.remainingSeconds))}</div>
                              <div class="muted">${w.expiresAt ? esc(formatVnDatetime(w.expiresAt)) : "—"}</div>
                            </td>
                            <td>
                              <button class="btn btn-navy btn-sm" data-open-wedding="${esc(w.id)}">Mở thiệp</button>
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

function renderTemplateLinkView(): string {
  const canWrite = state.user?.role !== "couple_viewer";
  const wb05 = REGISTERED_TEMPLATES.find((t) => t.id === "noir-editorial")!;
  const editableWeddings = state.weddings.filter((w) => !isWeddingLockedForEdit(w.lifecycleState));
  const resolved = state.resolvedTemplate;

  return `
    <div class="card">
      <div class="toolbar">
        <div>
          <h2 style="margin:0">Liên kết mẫu thiệp đã đăng ký</h2>
          <div class="muted" style="margin-top:4px">
            Dán đường dẫn preview chính thức hoặc mã mẫu trong thư viện được phép. Hệ thống không nhận URL website tùy ý.
          </div>
        </div>
        <button class="btn" id="btn-back-from-templates">${icons.arrowLeft()} <span>Về Tổng quan</span></button>
      </div>

      ${state.templateLinkError ? `<div class="banner banner-danger" role="alert">${esc(state.templateLinkError)}</div>` : ""}

      <form id="template-link-form">
        <div class="field">
          <label for="tpl-link-input">URL preview mẫu thiệp hoặc mã mẫu *</label>
          <input
            id="tpl-link-input"
            class="input"
            type="text"
            value="${esc(state.templateLinkInput)}"
            placeholder="https://wedding-templates-preview.wedding-core.workers.dev/templates/noir-editorial/14.0/ hoặc WB-05"
          />
        </div>
        <div class="actions-row">
          <button type="submit" class="btn btn-primary" id="btn-resolve-tpl-link">Nhận diện mẫu</button>
          <button type="button" class="btn" id="btn-fill-wb05-url">Dùng link mẫu WB-05 (V14)</button>
        </div>
      </form>
    </div>

    ${
      resolved
        ? `
          <div class="card">
            <div class="toolbar">
              <div>
                <h3 style="margin:0">${esc(resolved.name)}</h3>
                <div class="muted" style="margin-top:4px">
                  Mã mẫu: <strong>${esc(resolved.code)}</strong> · ID: <span class="mono">${esc(resolved.id)}</span> · Phiên bản cố định: <strong>${esc(resolved.version)}</strong>
                </div>
              </div>
              <span class="badge badge-active">Đã xác thực</span>
            </div>
            <p class="muted" style="margin-top:0">${esc(resolved.description)}</p>
            <div class="actions-row" style="margin-bottom:16px">
              ${
                resolved.canonicalPreviewUrl
                  ? `<a class="btn" href="${esc(resolved.canonicalPreviewUrl)}" target="_blank" rel="noopener noreferrer">${icons.eye()} <span>Mở trang mẫu (tab mới)</span></a>`
                  : ""
              }
              ${
                canWrite
                  ? `<button type="button" class="btn btn-primary" id="btn-create-with-tpl">${icons.plus()} <span>Tạo thiệp mới với mẫu này</span></button>`
                  : ""
              }
            </div>

            ${
              canWrite && editableWeddings.length > 0
                ? `
                  <div style="border-top:1px solid var(--border);padding-top:14px">
                    <div class="field" style="margin-bottom:10px">
                      <label for="tpl-attach-wedding-select">Hoặc gắn mẫu này vào thiệp đang chỉnh sửa</label>
                      <div class="actions-row">
                        <select id="tpl-attach-wedding-select" class="select" style="max-width:420px">
                          ${editableWeddings
                            .map(
                              (w) =>
                                `<option value="${esc(w.id)}" ${state.attachTargetWeddingId === w.id ? "selected" : ""}>${esc(w.brideName)} &amp; ${esc(w.groomName)} — ${esc(w.title)}</option>`,
                            )
                            .join("")}
                        </select>
                        <button type="button" class="btn btn-navy" id="btn-attach-tpl-wedding" ${state.attachingTemplate ? "disabled" : ""}>
                          ${state.attachingTemplate ? "Đang gắn mẫu..." : "Gắn vào thiệp đã chọn"}
                        </button>
                      </div>
                    </div>
                  </div>
                `
                : ""
            }
          </div>
        `
        : ""
    }

    <div class="card">
      <h3>Thư viện mẫu đã đăng ký</h3>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Mẫu thiệp</th>
              <th>Mã / ID</th>
              <th>Phiên bản</th>
              <th>URL preview được phép</th>
            </tr>
          </thead>
          <tbody>
            ${REGISTERED_TEMPLATES.filter((t) => t.hasGuestRenderer)
              .map(
                (t) => `
                  <tr>
                    <td><strong>${esc(t.name)}</strong></td>
                    <td><span class="mono">${esc(t.id)}</span></td>
                    <td><strong>${esc(t.version)}</strong></td>
                    <td>
                      <a href="${esc(t.canonicalPreviewUrl)}" target="_blank" rel="noopener noreferrer">${esc(t.canonicalPreviewUrl)}</a>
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

function renderUsersView(): string {
  if (state.user?.role !== "studio_admin") {
    return `
      <div class="card">
        <div class="banner banner-danger">Chỉ Quản trị viên mới có quyền tạo tài khoản mới.</div>
        <button class="btn" id="btn-back-from-users">${icons.arrowLeft()} <span>Về Tổng quan</span></button>
      </div>
    `;
  }
  const f = state.userForm;
  return `
    <div class="card" style="max-width:660px;margin:0 auto">
      <div class="toolbar">
        <h2 style="margin:0">Tạo tài khoản mới</h2>
        <button class="btn btn-sm" id="btn-back-from-users">${icons.arrowLeft()} <span>Về Tổng quan</span></button>
      </div>
      <div class="banner banner-info">
        Trang này dùng để cấp thêm tài khoản cho nhân viên hoặc cặp đôi. Hiện chưa có chức năng xem danh sách tài khoản hay đổi mật khẩu tự động.
      </div>
      ${state.userCreateError ? `<div class="banner banner-danger" role="alert">${esc(state.userCreateError)}</div>` : ""}
      ${
        state.userCreateSuccess
          ? `<div class="banner banner-success" role="status">
              Đã tạo tài khoản thành công cho <strong>${esc(state.userCreateSuccess.displayName)}</strong>
              (${esc(state.userCreateSuccess.email)} · ${esc(formatRoleVi(state.userCreateSuccess.role))}).
              Hãy gửi mật khẩu cho người dùng qua kênh riêng an toàn.
            </div>`
          : ""
      }
      <form id="create-user-form">
        <div class="form-grid-2">
          <div class="field">
            <label for="cu-email">Email đăng nhập *</label>
            <input id="cu-email" class="input" type="email" required value="${esc(f.email)}" placeholder="nhanvien@example.invalid" />
          </div>
          <div class="field">
            <label for="cu-name">Tên hiển thị *</label>
            <input id="cu-name" class="input" required maxlength="120" value="${esc(f.displayName)}" placeholder="Nguyễn Minh Thư" />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label for="cu-password">Mật khẩu ban đầu (tối thiểu 8 ký tự) *</label>
            <div class="input-with-action">
              <input id="cu-password" class="input" type="${f.showPassword ? "text" : "password"}" required minlength="8" maxlength="128" autocomplete="new-password" value="${esc(f.password)}" placeholder="Nhập mật khẩu" />
              <button type="button" class="input-icon-btn" id="btn-toggle-cu-pw" aria-label="${f.showPassword ? "Ẩn mật khẩu" : "Hiện mật khẩu"}">
                ${f.showPassword ? icons.eyeOff() : icons.eye()}
              </button>
            </div>
          </div>
          <div class="field">
            <label for="cu-role">Vai trò *</label>
            <select id="cu-role" class="select">
              <option value="couple_viewer" ${f.role === "couple_viewer" ? "selected" : ""}>Chỉ xem (quyền tối thiểu)</option>
              <option value="studio_editor" ${f.role === "studio_editor" ? "selected" : ""}>Biên tập viên (tạo &amp; sửa thiệp)</option>
              <option value="studio_admin" ${f.role === "studio_admin" ? "selected" : ""}>Quản trị viên (toàn quyền studio)</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label style="display:flex;align-items:center;gap:8px;font-weight:500">
            <input id="cu-confirm" type="checkbox" ${f.confirmed ? "checked" : ""} />
            <span>Tôi xác nhận tạo tài khoản mới với đúng email và vai trò đã chọn.</span>
          </label>
        </div>
        <div class="actions-row">
          <button type="submit" class="btn btn-primary" ${state.userCreateLoading || !f.confirmed ? "disabled" : ""}>
            ${state.userCreateLoading ? "Đang tạo..." : "Xác nhận tạo tài khoản"}
          </button>
        </div>
      </form>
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
          <h2 style="margin:0">Tạo thiệp cưới mới</h2>
          <button class="btn btn-sm" id="btn-close-create" ${dis}>Đóng</button>
        </div>
        ${state.createError ? `<div class="banner banner-danger" role="alert">${esc(state.createError)}</div>` : ""}
        <form id="create-wedding-form">
          <div class="field">
            <label for="cw-title">Tiêu đề thiệp *</label>
            <input id="cw-title" class="input" required maxlength="200" value="${esc(f.title)}" placeholder="Ví dụ: Lễ Thành Hôn Minh Anh & Hoàng Nam" ${dis} />
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label for="cw-bride">Tên cô dâu *</label>
              <input id="cw-bride" class="input" required maxlength="120" value="${esc(f.brideName)}" placeholder="Nguyễn Minh Anh" ${dis} />
            </div>
            <div class="field">
              <label for="cw-groom">Tên chú rể *</label>
              <input id="cw-groom" class="input" required maxlength="120" value="${esc(f.groomName)}" placeholder="Trần Hoàng Nam" ${dis} />
            </div>
          </div>
          <div class="form-grid-2">
            <div class="field">
              <label for="cw-bride-parents">Nhà gái (hai họ)</label>
              <input id="cw-bride-parents" class="input" maxlength="200" value="${esc(f.brideParents)}" placeholder="Ông Nguyễn Văn A & Bà Lê Thị B" ${dis} />
            </div>
            <div class="field">
              <label for="cw-groom-parents">Nhà trai (hai họ)</label>
              <input id="cw-groom-parents" class="input" maxlength="200" value="${esc(f.groomParents)}" placeholder="Ông Trần Văn C & Bà Phạm Thị D" ${dis} />
            </div>
          </div>
          <div class="field">
            <label for="cw-story">Lời ngỏ / Câu chuyện cặp đôi</label>
            <textarea id="cw-story" class="textarea" style="min-height:76px;font-family:inherit" maxlength="2000" placeholder="Đôi lời gửi tới người thân và bạn bè..." ${dis}>${esc(f.story)}</textarea>
          </div>
          <details class="advanced-box">
            <summary>Tùy chọn nâng cao (đường dẫn, múi giờ, thời gian lưu trữ)</summary>
            <div class="form-grid-3">
              <div class="field">
                <label for="cw-slug">Mã đường dẫn (tự tạo) *</label>
                <input id="cw-slug" class="input mono" required minlength="3" maxlength="80" pattern="[a-z0-9-]+" value="${esc(f.slug)}" placeholder="minh-anh-hoang-nam" ${dis} />
              </div>
              <div class="field">
                <label for="cw-timezone">Múi giờ</label>
                <input id="cw-timezone" class="input" value="${esc(f.timezone)}" required ${dis} />
              </div>
              <div class="field">
                <label for="cw-retention">Lưu lưu trữ (ngày)</label>
                <input id="cw-retention" class="input" type="number" min="7" max="3650" value="${esc(f.retentionDays)}" required ${dis} />
              </div>
            </div>
            <input id="cw-template" type="hidden" value="${esc(f.templateId)}" />
            <input id="cw-template-version" type="hidden" value="${esc(f.templateVersion)}" />
          </details>
          <div class="actions-row" style="justify-content:flex-end;margin-top:14px">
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

function renderCoupleTab(locked: boolean, canWrite: boolean): string {
  const d = state.editDraft!;
  const dis = locked || !canWrite || state.savingDraft || state.publishingWedding ? "disabled" : "";
  return `
    <div class="card">
      <h3>Thông tin cặp đôi &amp; hai họ</h3>
      <form id="edit-wedding-form">
        <div class="field">
          <label for="ew-title">Tiêu đề thiệp *</label>
          <input id="ew-title" class="input" value="${esc(d.title)}" required ${dis} />
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label for="ew-bride">Tên cô dâu *</label>
            <input id="ew-bride" class="input" value="${esc(d.brideName)}" required ${dis} />
          </div>
          <div class="field">
            <label for="ew-groom">Tên chú rể *</label>
            <input id="ew-groom" class="input" value="${esc(d.groomName)}" required ${dis} />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label for="ew-bride-parents">Nhà gái (hai họ)</label>
            <input id="ew-bride-parents" class="input" value="${esc(d.brideParents)}" placeholder="Ông ... & Bà ..." ${dis} />
          </div>
          <div class="field">
            <label for="ew-groom-parents">Nhà trai (hai họ)</label>
            <input id="ew-groom-parents" class="input" value="${esc(d.groomParents)}" placeholder="Ông ... & Bà ..." ${dis} />
          </div>
        </div>
        <div class="field">
          <label for="ew-story">Lời ngỏ / Câu chuyện cặp đôi</label>
          <textarea id="ew-story" class="textarea" style="min-height:96px;font-family:inherit" ${dis}>${esc(d.story)}</textarea>
        </div>
        <div class="actions-row">
          <button type="submit" class="btn btn-navy" ${dis || state.savingDraft ? "disabled" : ""}>
            ${state.savingDraft ? "Đang lưu..." : "Lưu nháp"}
          </button>
        </div>
      </form>
    </div>
  `;
}

function renderScheduleTab(detail: WeddingDetailResponse, locked: boolean, canWrite: boolean): string {
  const dis = locked || !canWrite ? "disabled" : "";
  return `
    <div class="card">
      <h3>Lịch cưới &amp; địa điểm (${detail.events.length})</h3>
      ${
        detail.events.length === 0
          ? `<div class="empty-state">Chưa có lịch sự kiện nào. Hãy thêm ít nhất 1 buổi lễ/tiệc cưới bên dưới trước khi Phát hành.</div>`
          : `
            <div class="table-wrap" style="margin-bottom:16px">
              <table>
                <thead>
                  <tr>
                    <th>Buổi lễ / Tiệc</th>
                    <th>Bên tổ chức</th>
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
                          <td><strong>${esc(ev.title)}</strong>${ev.lunar_date_display ? `<div class="muted">${esc(ev.lunar_date_display)}</div>` : ""}</td>
                          <td>${ev.side === "groom" ? "Nhà trai" : ev.side === "bride" ? "Nhà gái" : "Chung hai họ"}</td>
                          <td>${esc(ev.local_datetime.replace("T", " "))}</td>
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
        <h4 style="margin:8px 0 12px">Thêm hoặc cập nhật buổi lễ / tiệc</h4>
        <div class="form-grid-3">
          <div class="field">
            <label for="ev-title">Tên buổi lễ / tiệc *</label>
            <input id="ev-title" class="input" required placeholder="Tiệc Cưới Chính" ${dis} />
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
            <label for="ev-datetime">Ngày giờ (giờ Việt Nam) *</label>
            <input id="ev-datetime" class="input" type="datetime-local" required value="2027-08-20T18:00" ${dis} />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label for="ev-venue">Tên địa điểm / Nhà hàng *</label>
            <input id="ev-venue" class="input" required placeholder="Trung tâm tiệc cưới mẫu" ${dis} />
          </div>
          <div class="field">
            <label for="ev-address">Địa chỉ chi tiết</label>
            <input id="ev-address" class="input" placeholder="Số 01 Đường Mẫu, Quận..." ${dis} />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label for="ev-lunar">Ngày âm lịch (tùy chọn)</label>
            <input id="ev-lunar" class="input" placeholder="Ngày 18 tháng 7 năm Đinh Mùi" ${dis} />
          </div>
          <div class="field">
            <label for="ev-maps">Link Google Maps (tùy chọn)</label>
            <input id="ev-maps" class="input" placeholder="https://maps.google.com/..." ${dis} />
          </div>
        </div>
        <details class="advanced-box" style="margin-bottom:12px">
          <summary>Mã sự kiện (tự tạo từ tên buổi lễ)</summary>
          <div class="field" style="margin-bottom:0">
            <label for="ev-slug">Mã sự kiện (dùng khi nhập danh sách CSV)</label>
            <input id="ev-slug" class="input mono" pattern="[a-z0-9-]+" placeholder="tiec-cuoi-chinh" ${dis} />
          </div>
        </details>
        <button type="submit" class="btn btn-primary" ${dis}>Lưu lịch cưới</button>
      </form>
    </div>
  `;
}

function renderAppearanceTab(locked: boolean, canWrite: boolean): string {
  const d = state.editDraft!;
  const dis = locked || !canWrite || state.savingDraft || state.publishingWedding ? "disabled" : "";
  return `
    <div class="card">
      <h3>Giao diện &amp; phong cách thiệp</h3>
      <form id="appearance-form">
        <div class="form-grid-3">
          <div class="field">
            <label for="ap-template">Phong cách mẫu thiệp</label>
            <select id="ap-template" class="select" ${dis}>
              <option value="noir-editorial" ${d.templateId === "noir-editorial" ? "selected" : ""}>WB-05 · Noir Editorial (V14) — Sẵn sàng</option>
              <option value="champagne-paper" ${d.templateId === "champagne-paper" ? "selected" : ""}>Champagne Paper (V18) — Sẵn sàng</option>
              <option value="ivory" ${d.templateId === "ivory" ? "selected" : ""} disabled>Ngà cổ điển (Ivory) — Chưa hỗ trợ hiển thị khách</option>
              <option value="minimal" ${d.templateId === "minimal" ? "selected" : ""} disabled>Tối giản hiện đại — Chưa hỗ trợ hiển thị khách</option>
              <option value="floral" ${d.templateId === "floral" ? "selected" : ""} disabled>Hoa lãng mạn — Chưa hỗ trợ hiển thị khách</option>
            </select>
            <div class="muted" style="margin-top:4px">
              Phiên bản cố định khi phát hành: <strong>${esc(d.templateVersion)}</strong>
              ${
                !hasGuestRendererForTemplate(d.templateId, d.templateVersion)
                  ? ` · <span style="color:var(--danger)">Mẫu hiện tại chưa có trình hiển thị khách — hãy chuyển sang WB-05 (V14) trước khi phát hành.</span>`
                  : ""
              }
            </div>
          </div>
          <div class="field">
            <label for="ap-accent">Màu chủ đạo</label>
            <input id="ap-accent" class="input mono" value="${esc(d.accent)}" ${dis} />
          </div>
          <div class="field">
            <label for="ap-bg">Màu nền thiệp</label>
            <input id="ap-bg" class="input mono" value="${esc(d.background)}" ${dis} />
          </div>
        </div>
        <div class="field">
          <label style="display:flex;align-items:center;gap:8px;font-weight:500">
            <input id="ap-guestbook" type="checkbox" ${d.publicGuestbook ? "checked" : ""} ${dis} />
            <span>Cho phép hiển thị sổ lời chúc công khai trên thiệp khách mời (khi có web khách mời)</span>
          </label>
        </div>
        <button type="submit" class="btn btn-navy" ${dis || state.savingDraft ? "disabled" : ""}>
          ${state.savingDraft ? "Đang lưu..." : "Lưu giao diện"}
        </button>
      </form>
    </div>
  `;
}

function renderExpiryTab(detail: WeddingDetailResponse, locked: boolean, canWrite: boolean): string {
  const w = detail.wedding;
  const canAdjust =
    canWrite &&
    !locked &&
    w.lifecycleState !== "draft" &&
    w.lifecycleState !== "archived" &&
    Boolean(w.firstPublishedAt);
  const dis = canAdjust ? "" : "disabled";

  const currentExpMs = w.expiresAt ? Date.parse(w.expiresAt) : NaN;
  const previewExtendIso =
    !Number.isNaN(currentExpMs) && state.extendDaysDraft > 0
      ? new Date(currentExpMs + state.extendDaysDraft * 86400 * 1000).toISOString()
      : null;

  const exactIsoPreview = vnDatetimeLocalToIso(state.exactVnDatetimeDraft);
  const exactMs = exactIsoPreview ? Date.parse(exactIsoPreview) : NaN;
  const isShortening = !Number.isNaN(exactMs) && !Number.isNaN(currentExpMs) && exactMs < currentExpMs;

  return `
    <div class="card">
      <h3>Thời hạn thiệp</h3>
      <div class="kpi-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
        <div class="kpi-card">
          <div class="kpi-label">Bắt đầu phát hành</div>
          <div style="font-weight:700;margin-top:6px">${esc(formatVnDatetime(w.firstPublishedAt))}</div>
          <div class="muted">Mặc định 15 ngày từ lần đầu</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Hạn sử dụng hiện tại</div>
          <div style="font-weight:700;margin-top:6px">${esc(formatVnDatetime(w.expiresAt))}</div>
          <div class="muted">Giờ Việt Nam (UTC+7)</div>
        </div>
        <div class="kpi-card">
          <div class="kpi-label">Thời gian còn lại</div>
          <div style="font-weight:700;margin-top:6px">${esc(formatRemaining(w.remainingSeconds))}</div>
          <div class="muted">Giữ nguyên link cũ khi gia hạn</div>
        </div>
      </div>

      ${
        !canAdjust
          ? `<div class="banner banner-warn">
              ${
                locked
                  ? "Thiệp đã hết hạn hoặc đã dọn dữ liệu — không thể chỉnh sửa hay gia hạn thêm."
                  : w.lifecycleState === "draft"
                    ? "Thiệp đang là bản nháp, chưa bắt đầu tính hạn. Bấm Phát hành để kích hoạt thời hạn 15 ngày."
                    : "Chỉ Quản trị viên hoặc Biên tập viên mới có quyền thay đổi thời hạn thiệp."
              }
            </div>`
          : `
            <div class="card" style="background:var(--surface-subtle)">
              <h4 style="margin:0 0 10px">Gia hạn thêm ngày</h4>
              <div class="actions-row" style="margin-bottom:12px">
                <button type="button" class="btn ${state.extendDaysDraft === 7 ? "btn-primary" : ""}" data-pick-extend="7" ${dis}>+ 7 ngày</button>
                <button type="button" class="btn ${state.extendDaysDraft === 15 ? "btn-primary" : ""}" data-pick-extend="15" ${dis}>+ 15 ngày</button>
                <button type="button" class="btn ${state.extendDaysDraft === 30 ? "btn-primary" : ""}" data-pick-extend="30" ${dis}>+ 30 ngày</button>
              </div>
              ${
                previewExtendIso
                  ? `<div class="expiry-compare">
                      <span><strong>Mốc cũ:</strong> ${esc(formatVnDatetime(w.expiresAt))}</span>
                      <span>→</span>
                      <span><strong>Mốc mới (+${state.extendDaysDraft} ngày):</strong> ${esc(formatVnDatetime(previewExtendIso))}</span>
                    </div>`
                  : ""
              }
              <form id="custom-extend-form" class="actions-row" style="align-items:flex-end">
                <div class="field" style="margin:0;width:180px">
                  <label for="ext-days">Số ngày cộng thêm</label>
                  <input id="ext-days" class="input" type="number" min="1" max="365" value="${state.extendDaysDraft}" required ${dis} />
                </div>
                <button type="submit" class="btn btn-primary" ${dis}>Xác nhận gia hạn</button>
              </form>
            </div>

            <div class="card" style="background:var(--surface-subtle)">
              <h4 style="margin:0 0 10px">Chọn ngày giờ hết hạn cụ thể (giờ Việt Nam)</h4>
              <form id="exact-expiry-form">
                <div class="field" style="max-width:320px">
                  <label for="exact-vn-dt">Ngày giờ hết hạn mới</label>
                  <input id="exact-vn-dt" class="input" type="datetime-local" required value="${esc(state.exactVnDatetimeDraft)}" ${dis} />
                </div>
                ${
                  exactIsoPreview && !Number.isNaN(exactMs)
                    ? `<div class="expiry-compare">
                        <span><strong>Mốc cũ:</strong> ${esc(formatVnDatetime(w.expiresAt))}</span>
                        <span>→</span>
                        <span><strong>Mốc mới:</strong> ${esc(formatVnDatetime(exactIsoPreview))}</span>
                      </div>`
                    : ""
                }
                ${
                  isShortening
                    ? `<div class="banner banner-warn">Mốc bạn chọn sớm hơn mốc hiện tại (rút ngắn thời hạn thiệp). Vui lòng xác nhận bên dưới trước khi lưu.</div>`
                    : ""
                }
                <div class="field">
                  <label style="display:flex;align-items:center;gap:8px;font-weight:500">
                    <input id="confirm-shorten" type="checkbox" ${state.confirmShortenChecked ? "checked" : ""} ${dis} />
                    <span>Tôi xác nhận rút ngắn thời hạn thiệp nếu mốc mới sớm hơn mốc hiện tại.</span>
                  </label>
                </div>
                <button type="submit" class="btn ${isShortening ? "btn-danger" : "btn-navy"}" ${dis || (isShortening && !state.confirmShortenChecked) ? "disabled" : ""}>
                  Lưu mốc thời hạn mới
                </button>
              </form>
            </div>
          `
      }

      <details class="advanced-box">
        <summary>Chi tiết kỹ thuật (nâng cao)</summary>
        <div class="muted">
          <div>Mốc UTC phát hành đầu: <span class="mono">${esc(w.firstPublishedAt ?? "—")}</span></div>
          <div>Mốc UTC hết hạn: <span class="mono">${esc(w.expiresAt ?? "—")}</span></div>
          <div>Phiên bản đồng bộ thời hạn (<code>expiryVersion</code>): <span class="mono">${w.expiryVersion}</span></div>
        </div>
      </details>
    </div>
  `;
}

function renderGuestsTab(detail: WeddingDetailResponse, locked: boolean, canWrite: boolean): string {
  const dis = locked || !canWrite ? "disabled" : "";
  const gData = state.guestsData;
  const totalGuests = gData?.total ?? 0;
  const expectedBindKey = buildCsvPreviewBindingKey(
    detail.wedding.id,
    state.csvText,
    state.csvDuplicateStrategy,
  );
  const previewIsFresh =
    Boolean(state.csvPreview) &&
    state.csvPreviewBoundKey === expectedBindKey &&
    (state.csvPreview?.errorCount ?? 1) === 0;

  const step1Done = Boolean(state.csvText.trim());
  const step2Done = previewIsFresh;
  const step3Done = Boolean(state.csvCommit);

  return `
    <div class="card">
      <h3>Nhập danh sách khách hàng loạt</h3>
      <div class="stepper-compact" aria-label="Tiến trình nhập khách">
        <span class="step-pill ${step1Done ? "done" : "active"}">
          <span class="step-pill-num">1</span> Tải danh sách
        </span>
        <span class="step-arrow">→</span>
        <span class="step-pill ${step2Done ? "done" : step1Done ? "active" : ""}">
          <span class="step-pill-num">2</span> Kiểm tra danh sách
        </span>
        <span class="step-arrow">→</span>
        <span class="step-pill ${step3Done ? "done" : step2Done ? "active" : ""}">
          <span class="step-pill-num">3</span> Xác nhận tạo link
        </span>
      </div>

      <div class="actions-row" style="margin-bottom:12px">
        <label class="btn ${!step1Done ? "btn-primary" : ""} file-label-btn">
          ${icons.upload()} <span>Chọn file CSV từ máy</span>
          <input id="csv-file-input" class="sr-file-input" type="file" accept=".csv,text/csv" ${dis} />
        </label>
        <button type="button" class="btn" id="btn-download-sample-csv">${icons.download()} <span>Tải file CSV mẫu</span></button>
        <button type="button" class="btn" id="btn-fill-sample-csv" ${dis}>Dùng 3 khách mẫu thử</button>
        ${
          step1Done && !previewIsFresh
            ? `<button type="button" class="btn btn-primary" id="btn-csv-preview" ${dis || state.csvLoading ? "disabled" : ""}>
                ${state.csvLoading ? "Đang kiểm tra..." : "Kiểm tra danh sách"}
              </button>`
            : ""
        }
        ${
          previewIsFresh
            ? `<button type="button" class="btn btn-primary" id="btn-csv-commit" ${dis || state.csvLoading ? "disabled" : ""}>
                ${state.csvLoading ? "Đang tạo link..." : "Xác nhận tạo link mời"}
              </button>`
            : ""
        }
      </div>
      ${state.csvFileName ? `<div class="muted" style="margin-bottom:10px">Đã chọn file: <strong>${esc(state.csvFileName)}</strong></div>` : ""}

      ${
        state.csvPreview && state.csvPreviewBoundKey === expectedBindKey
          ? `
            <div class="banner ${state.csvPreview.errorCount > 0 ? "banner-danger" : "banner-success"}">
              Tổng số dòng: <strong>${state.csvPreview.totalRows}</strong> · Hợp lệ: <strong>${state.csvPreview.validCount}</strong> · Lỗi: <strong>${state.csvPreview.errorCount}</strong> · Cảnh báo trùng tên: <strong>${state.csvPreview.duplicateWarningCount}</strong>
            </div>
            ${
              state.csvPreview.errors.length > 0
                ? `
                  <div class="table-wrap" style="margin-bottom:12px">
                    <table>
                      <thead><tr><th>Dòng</th><th>Mục lỗi</th><th>Chi tiết</th></tr></thead>
                      <tbody>
                        ${state.csvPreview.errors
                          .map((e) => `<tr><td>${e.row}</td><td>${esc(e.field)}</td><td>${esc(e.message)}</td></tr>`)
                          .join("")}
                      </tbody>
                    </table>
                  </div>
                `
                : ""
            }
            ${
              state.csvPreview.sampleValidRows.length > 0
                ? `
                  <div class="table-wrap" style="margin-bottom:12px">
                    <table>
                      <thead><tr><th>Xem trước khách hợp lệ</th><th>Xưng hô</th><th>Số người tối đa</th></tr></thead>
                      <tbody>
                        ${state.csvPreview.sampleValidRows
                          .slice(0, 6)
                          .map(
                            (r) =>
                              `<tr><td><strong>${esc(r.displayName)}</strong></td><td>${esc(r.salutation)}</td><td>${r.partySizeLimit}</td></tr>`,
                          )
                          .join("")}
                      </tbody>
                    </table>
                  </div>
                `
                : ""
            }
          `
          : ""
      }

      ${
        state.csvCommit
          ? `
            <div class="banner banner-success">
              <strong>${state.csvCommit.idempotentReplay ? "Danh sách này đã được nhập trước đó — không tạo trùng khách." : "Đã tạo danh sách khách và link mời thành công!"}</strong>
              Thêm mới: ${state.csvCommit.counts.created} · Cập nhật: ${state.csvCommit.counts.updated}.
            </div>
          `
          : ""
      }

      <details class="advanced-box">
        <summary>Tùy chọn nâng cao (dán danh sách nhanh, xử lý trùng tên, khóa chống lặp)</summary>
        <div class="field">
          <label for="csv-textarea">Nội dung danh sách CSV</label>
          <textarea id="csv-textarea" class="textarea" placeholder="display_name,salutation,party_size_limit,event_slugs" ${dis}>${esc(state.csvText)}</textarea>
        </div>
        <div class="form-grid-2">
          <div class="field">
            <label for="csv-strategy">Khi gặp khách trùng tên</label>
            <select id="csv-strategy" class="select" ${dis}>
              <option value="create_separate" ${state.csvDuplicateStrategy === "create_separate" ? "selected" : ""}>Tạo khách riêng biệt</option>
              <option value="overwrite_existing" ${state.csvDuplicateStrategy === "overwrite_existing" ? "selected" : ""}>Cập nhật thông tin khách đã có</option>
            </select>
          </div>
          <div class="field">
            <label for="csv-idem-key">Khóa chống gửi lặp</label>
            <div class="actions-row" style="flex-wrap:nowrap">
              <input id="csv-idem-key" class="input mono" value="${esc(state.csvIdempotencyKey)}" placeholder="Tự động tạo" ${dis} />
              <button type="button" class="btn btn-sm" id="btn-regen-idem" ${dis}>Tạo mới</button>
            </div>
          </div>
        </div>
      </details>
    </div>

    <div class="card">
      <h3>Thêm 1 khách mời thủ công</h3>
      ${
        detail.events.length === 0
          ? `<div class="muted">Cần thêm ít nhất 1 lịch cưới trong tab <strong>Lịch cưới &amp; địa điểm</strong> trước khi thêm khách mời.</div>`
          : `
            <form id="manual-guest-form">
              <div class="form-grid-3">
                <div class="field">
                  <label for="mg-name">Tên khách mời *</label>
                  <input id="mg-name" class="input" required placeholder="Anh Minh Tuấn" ${dis} />
                </div>
                <div class="field">
                  <label for="mg-salutation">Xưng hô</label>
                  <input id="mg-salutation" class="input" value="Thân mời" required ${dis} />
                </div>
                <div class="field">
                  <label for="mg-limit">Số người tối đa</label>
                  <input id="mg-limit" class="input" type="number" min="1" max="20" value="2" required ${dis} />
                </div>
              </div>
              <button type="submit" class="btn btn-navy" ${dis || state.manualGuestLoading ? "disabled" : ""}>
                ${icons.plus()} <span>${state.manualGuestLoading ? "Đang thêm..." : "Thêm khách & tạo link"}</span>
              </button>
            </form>
          `
      }
    </div>

    <div class="card">
      <div class="toolbar">
        <h3 style="margin:0">Danh sách khách mời (${totalGuests})</h3>
        ${
          gData && gData.total > gData.limit
            ? `
              <div class="actions-row">
                <button class="btn btn-sm" id="btn-guests-prev" ${gData.page <= 1 ? "disabled" : ""}>← Trang trước</button>
                <span class="muted">Trang ${gData.page} / ${Math.max(1, Math.ceil(gData.total / gData.limit))}</span>
                <button class="btn btn-sm" id="btn-guests-next" ${gData.page * gData.limit >= gData.total ? "disabled" : ""}>Trang sau →</button>
              </div>
            `
            : ""
        }
      </div>
      ${
        state.guestsLoading
          ? `<div class="loading-box"><div class="spinner"></div><span>Đang tải danh sách khách...</span></div>`
          : !gData || gData.guests.length === 0
            ? `<div class="empty-state">Chưa có khách mời nào trong thiệp này.</div>`
            : `
              <div class="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Khách mời</th>
                      <th>Số người tối đa</th>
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
                                      <button class="btn btn-sm" data-reveal-invite="${esc(g.activeInviteId)}" data-guest-name="${esc(g.displayName)}" ${dis}>Xem link</button>
                                      <button class="btn btn-sm" data-reissue-guest="${esc(g.id)}" ${dis}>Đổi link mới</button>
                                      <button class="btn btn-sm btn-danger" data-revoke-invite="${esc(g.activeInviteId)}" ${dis}>Thu hồi</button>
                                    `
                                    : `<button class="btn btn-sm btn-primary" data-issue-guest="${esc(g.id)}" ${dis}>Tạo link</button>`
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
            `
      }
    </div>

    <div class="card">
      <h3>Chia sẻ link (chưa gửi thật)</h3>
      <div class="banner banner-warn">
        <strong>Chưa gửi tin tự động:</strong> Hiện chưa có giao diện thiệp khách mời và chưa bật gửi SMS/Messenger thật. Bạn có thể tạo sẵn lời mời để copy gửi tay và đánh dấu đã chia sẻ.
      </div>
      <div class="field">
        <label for="share-template">Mẫu lời mời</label>
        <textarea id="share-template" class="textarea" style="min-height:74px;font-family:inherit" ${dis}>${esc(state.shareTemplate)}</textarea>
      </div>
      <div class="actions-row" style="margin-bottom:12px">
        <button class="btn btn-navy" id="btn-generate-bulk-share" ${dis || totalGuests === 0 || state.deliveryLoading ? "disabled" : ""}>
          ${icons.copy()} <span>${state.deliveryLoading ? "Đang tạo lời mời..." : `Tạo lời mời cho toàn bộ khách (${totalGuests})`}</span>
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
                <thead><tr><th>Khách mời</th><th>Nội dung lời mời</th><th>Thao tác</th></tr></thead>
                <tbody>
                  ${state.deliveryPreviews
                    .map(
                      (p, idx) => `
                        <tr>
                          <td><strong>${esc(p.displayName)}</strong></td>
                          <td>
                            <div style="white-space:pre-wrap;font-size:13px">${esc(p.messageText)}</div>
                            ${isExampleTemplateUrl(p.inviteUrl) ? `<span class="badge badge-warn" style="margin-top:4px">Link thử nghiệm · chưa gửi thật</span>` : ""}
                          </td>
                          <td>
                            <div class="actions-row">
                              <button class="btn btn-sm" data-copy-share-idx="${idx}">Copy</button>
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
          : ""
      }
    </div>
  `;
}

function renderResponsesTab(): string {
  if (state.responsesLoading) {
    return `<div class="card"><div class="loading-box"><div class="spinner"></div><span>Đang tải danh sách phản hồi...</span></div></div>`;
  }
  const rData = state.rsvpsData;
  const wData = state.wishesData;
  const allRsvps = rData?.rsvps ?? [];
  const allWishes = wData?.wishes ?? [];
  const attendingPageRows = allRsvps.filter((r) => r.status === "attending");
  const declinedPageRows = allRsvps.filter((r) => r.status === "declined");
  const maybePageRows = allRsvps.filter((r) => r.status === "maybe");

  const eventTitlesById: Record<string, string> = {};
  for (const ev of state.detail?.events ?? []) {
    eventTitlesById[ev.id] = ev.title;
  }
  const metrics = computeResponseMetrics({
    rsvpsData: rData,
    totalGuests: state.responsesGuestTotal,
    eventCount: state.detail?.events.length ?? 0,
    eventTitlesById,
  });

  const rsvpTotalPages = Math.max(1, Math.ceil((rData?.total ?? 0) / (rData?.limit ?? 25)));
  const wishTotalPages = Math.max(1, Math.ceil((wData?.total ?? 0) / (wData?.limit ?? 25)));
  const showRsvpPagination = shouldShowRsvpPagination(rData);

  return `
    <div class="card">
      <div class="toolbar">
        <h3 style="margin:0">Xác nhận tham dự &amp; Lời chúc</h3>
        <div class="actions-row">
          <select id="export-type-select" class="select select-auto" aria-label="Chọn danh sách cần xuất">
            <option value="rsvps" ${state.exportTypeSelected === "rsvps" ? "selected" : ""}>Xác nhận tham dự</option>
            <option value="guests" ${state.exportTypeSelected === "guests" ? "selected" : ""}>Danh sách khách mời</option>
            <option value="wishes" ${state.exportTypeSelected === "wishes" ? "selected" : ""}>Danh sách lời chúc</option>
          </select>
          <button class="btn" id="btn-export-selected">${icons.download()} <span>Xuất danh sách</span></button>
        </div>
      </div>

      <div class="kpi-strip kpi-strip-5">
        <div class="kpi-cell">
          <div class="kpi-cell-label">Tham dự</div>
          <div class="kpi-cell-val">${metrics.attendingResponses} lượt</div>
          <div class="kpi-cell-sub">${metrics.attendingPeople} người dự tiệc${metrics.isMultiEvent ? " · theo buổi" : ""}</div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-cell-label">Không tham dự</div>
          <div class="kpi-cell-val">${metrics.declinedResponses} lượt</div>
          <div class="kpi-cell-sub">Đã báo vắng</div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-cell-label">Chưa chắc</div>
          <div class="kpi-cell-val">${metrics.maybeResponses} lượt</div>
          <div class="kpi-cell-sub">Cần liên hệ lại</div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-cell-label">Chờ trả lời</div>
          <div class="kpi-cell-val">${metrics.pendingGuests !== null ? `${metrics.pendingGuests} khách` : "Theo buổi"}</div>
          <div class="kpi-cell-sub">${esc(metrics.pendingScopeNote)}</div>
        </div>
        <div class="kpi-cell">
          <div class="kpi-cell-label">Lời chúc</div>
          <div class="kpi-cell-val">${wData?.total ?? 0}</div>
          <div class="kpi-cell-sub">Lời chúc gửi cặp đôi</div>
        </div>
      </div>

      ${
        metrics.perEvent.length > 1
          ? `
            <details class="advanced-box" style="margin-top:0;margin-bottom:14px">
              <summary>Tổng hợp theo từng sự kiện (${metrics.perEvent.length} buổi)</summary>
              <div class="table-wrap" style="margin-top:8px">
                <table>
                  <thead>
                    <tr>
                      <th>Buổi tiệc / Sự kiện</th>
                      <th>Tham dự</th>
                      <th>Số người</th>
                      <th>Không tham dự</th>
                      <th>Chưa chắc</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${metrics.perEvent
                      .map(
                        (ev) => `
                          <tr>
                            <td><strong>${esc(ev.eventTitle)}</strong></td>
                            <td>${ev.attendingCount} lượt</td>
                            <td>${ev.attendingPartySize} người</td>
                            <td>${ev.declinedCount} lượt</td>
                            <td>${ev.maybeCount} lượt</td>
                          </tr>
                        `,
                      )
                      .join("")}
                  </tbody>
                </table>
              </div>
            </details>
          `
          : ""
      }

      <div class="subtabs" role="tablist">
        <button class="subtab-btn ${state.responseSubTab === "attending" ? "active" : ""}" data-resp-subtab="attending">Tham dự (${metrics.attendingResponses})</button>
        <button class="subtab-btn ${state.responseSubTab === "declined" ? "active" : ""}" data-resp-subtab="declined">Không tham dự (${metrics.declinedResponses})</button>
        <button class="subtab-btn ${state.responseSubTab === "maybe" ? "active" : ""}" data-resp-subtab="maybe">Chưa chắc (${metrics.maybeResponses})</button>
        <button class="subtab-btn ${state.responseSubTab === "wishes" ? "active" : ""}" data-resp-subtab="wishes">Lời chúc (${wData?.total ?? 0})</button>
      </div>

      ${
        state.responseSubTab === "wishes"
          ? `
            ${
              allWishes.length === 0
                ? `<div class="empty-state">Chưa có lời chúc nào trên trang ${state.wishesPage}.</div>`
                : `
                  <div class="table-wrap">
                    <table>
                      <thead><tr><th>Khách mời</th><th>Nội dung lời chúc</th><th>Thời gian</th></tr></thead>
                      <tbody>
                        ${allWishes
                          .map(
                            (w) => `
                              <tr>
                                <td><strong>${esc(w.guestDisplayName)}</strong></td>
                                <td>${esc(w.message)}</td>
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
            ${
              (wData?.total ?? 0) > 0
                ? `
                  <div class="pagination-bar">
                    <span>Trang ${state.wishesPage} / ${wishTotalPages} (${wData?.total ?? 0} lời chúc)</span>
                    <div class="actions-row">
                      <button type="button" class="btn btn-sm" id="btn-wishes-prev" ${state.wishesPage <= 1 ? "disabled" : ""}>← Trang trước</button>
                      <button type="button" class="btn btn-sm" id="btn-wishes-next" ${state.wishesPage >= wishTotalPages ? "disabled" : ""}>Trang sau →</button>
                    </div>
                  </div>
                `
                : ""
            }
          `
          : (() => {
              const rows =
                state.responseSubTab === "attending"
                  ? attendingPageRows
                  : state.responseSubTab === "declined"
                    ? declinedPageRows
                    : maybePageRows;
              return `
                ${
                  rows.length === 0
                    ? `<div class="empty-state">${
                        rsvpTotalPages > 1
                          ? `Không có lượt phản hồi thuộc mục này trên trang ${state.rsvpsPage} / ${rsvpTotalPages}. Hãy dùng nút phân trang bên dưới để xem trang khác.`
                          : "Chưa có lượt phản hồi nào trong mục này."
                      }</div>`
                    : `
                      <div class="table-wrap">
                        <table>
                          <thead><tr><th>Khách mời</th><th>Buổi tiệc</th><th>Số người</th><th>Ghi chú</th><th>Cập nhật</th></tr></thead>
                          <tbody>
                            ${rows
                              .map(
                                (r) => `
                                  <tr>
                                    <td><strong>${esc(r.guestDisplayName)}</strong></td>
                                    <td>${esc(r.eventTitle)}</td>
                                    <td>${r.partySize} người</td>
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
                ${
                  showRsvpPagination
                    ? `
                      <div class="pagination-bar">
                        <span>Trang ${state.rsvpsPage} / ${rsvpTotalPages} (tổng ${rData?.total ?? 0} lượt phản hồi)</span>
                        <div class="actions-row">
                          <button type="button" class="btn btn-sm" id="btn-rsvps-prev" ${state.rsvpsPage <= 1 ? "disabled" : ""}>← Trang trước</button>
                          <button type="button" class="btn btn-sm" id="btn-rsvps-next" ${state.rsvpsPage >= rsvpTotalPages ? "disabled" : ""}>Trang sau →</button>
                        </div>
                      </div>
                    `
                    : ""
                }
              `;
            })()
      }
    </div>
  `;
}

function renderDetailView(): string {
  if (state.detailLoading) {
    return `<div class="card"><div class="loading-box"><div class="spinner"></div><span>Đang tải thông tin thiệp...</span></div></div>`;
  }
  if (state.detailError || !state.detail || !state.editDraft) {
    return `
      <div class="card">
        <div class="banner banner-danger">${esc(state.detailError ?? "Không tải được thông tin thiệp.")}</div>
        <button class="btn" id="btn-back-dashboard-err">${icons.arrowLeft()} <span>Quay lại danh sách</span></button>
      </div>
    `;
  }

  const w = state.detail.wedding;
  const badge = lifecycleBadge(w.lifecycleState);
  const locked = isWeddingLockedForEdit(w.lifecycleState);
  const canWrite = state.user?.role !== "couple_viewer";
  const busy = state.savingDraft || state.publishingWedding;
  const dis = locked || !canWrite ? "disabled" : "";
  const effectiveTplId = state.editDraft.templateId;
  const effectiveTplVer = state.editDraft.templateVersion;
  const templateReadyForPublish = hasGuestRendererForTemplate(effectiveTplId, effectiveTplVer);

  return `
    <div class="detail-header">
      <div>
        <h1 class="detail-header-title">${esc(w.brideName)} &amp; ${esc(w.groomName)}</h1>
        <div class="detail-header-meta">
          <span class="badge ${badge.cls}">${esc(badge.label)}</span>
          <span>${esc(formatRemaining(w.remainingSeconds))}</span>
          ${state.hasUnsavedChanges ? `<span class="unsaved-pill">Có thay đổi chưa lưu</span>` : ""}
        </div>
      </div>
      <div class="actions-row">
        <button class="btn" id="btn-header-save" ${dis || busy ? "disabled" : ""}>
          ${state.savingDraft ? "Đang lưu..." : "Lưu nháp"}
        </button>
        <button class="btn" id="btn-preview-dto" ${busy ? "disabled" : ""}>${icons.eye()} <span>Xem trước dữ liệu</span></button>
        <button class="btn btn-primary" id="btn-publish-wedding" ${dis || busy || !templateReadyForPublish ? "disabled" : ""} title="${!templateReadyForPublish ? "Mẫu thiệp hiện tại chưa có trình hiển thị khách mời" : ""}">
          ${icons.send()} <span>${state.publishingWedding ? "Đang phát hành..." : w.firstPublishedAt ? "Cập nhật phát hành" : "Phát hành"}</span>
        </button>
      </div>
    </div>
    ${
      !locked && !templateReadyForPublish
        ? `<div class="banner banner-warn">
            Thiệp đang gắn mẫu <strong>${esc(effectiveTplId)} (v${esc(effectiveTplVer)})</strong> chưa có trình hiển thị khách mời. Snapshot cũ được giữ nguyên; hãy chọn <strong>WB-05 · Noir Editorial (V14)</strong> trong tab <strong>Giao diện</strong> (hoặc mục <strong>Liên kết mẫu thiệp</strong>) trước khi phát hành.
          </div>`
        : ""
    }
    ${
      locked
        ? `<div class="banner banner-danger">
            Thiệp đang ở trạng thái <strong>${esc(badge.label)}</strong>. Các thao tác chỉnh sửa, phát hành và gia hạn đã được khóa.
          </div>`
        : ""
    }

    <nav class="tabs" aria-label="Danh mục chỉnh sửa thiệp">
      <button class="tab-btn ${state.detailTab === "couple" ? "active" : ""}" data-tab="couple">${icons.rings(15)} <span>Thông tin cặp đôi</span></button>
      <button class="tab-btn ${state.detailTab === "schedule" ? "active" : ""}" data-tab="schedule">${icons.calendar()} <span>Lịch cưới &amp; địa điểm</span></button>
      <button class="tab-btn ${state.detailTab === "appearance" ? "active" : ""}" data-tab="appearance">${icons.palette()} <span>Giao diện</span></button>
      <button class="tab-btn ${state.detailTab === "editor" ? "active" : ""}" data-tab="editor">${icons.sparkles()} <span>Chỉnh sửa thiệp</span></button>
      <button class="tab-btn ${state.detailTab === "guests" ? "active" : ""}" data-tab="guests">${icons.users()} <span>Khách mời</span></button>
      <button class="tab-btn ${state.detailTab === "expiry" ? "active" : ""}" data-tab="expiry">${icons.clock()} <span>Thời hạn thiệp</span></button>
      <button class="tab-btn ${state.detailTab === "responses" ? "active" : ""}" data-tab="responses">${icons.heart()} <span>Phản hồi</span></button>
    </nav>

    ${
      state.detailTab === "couple"
        ? renderCoupleTab(locked, canWrite)
        : state.detailTab === "schedule"
          ? renderScheduleTab(state.detail, locked, canWrite)
          : state.detailTab === "appearance"
            ? renderAppearanceTab(locked, canWrite)
            : state.detailTab === "editor"
              ? renderVisualEditorTab({
                  detail: state.detail,
                  draft: state.editDraft,
                  selectedSectionId: state.editorSectionId,
                  selectedSlotKey: state.editorSlotKey,
                  previewWidth: state.editorPreviewWidth,
                  canUndo: editorUndoStack.canUndo(),
                  canRedo: editorUndoStack.canRedo(),
                  locked,
                  canWrite,
                  busy,
                  addingMedia: state.editorAddingMedia,
                  uploadingFile: state.editorUploadingFile,
                  uploadingAudio: state.editorUploadingAudio,
                  uploadPreviewUrl: state.editorUploadPreviewUrl,
                  mediaBlobUrlMap: editorMediaHydrator.getObjectUrlMap(),
                  hasMediaPreviewError: editorMediaHydrator.hasAnyError(
                    sessionStore.getGeneration(),
                    state.detail.wedding.id,
                  ),
                })
              : state.detailTab === "guests"
              ? renderGuestsTab(state.detail, locked, canWrite)
              : state.detailTab === "expiry"
                ? renderExpiryTab(state.detail, locked, canWrite)
                : renderResponsesTab()
    }
  `;
}

function renderExtraModals(): string {
  let html = "";
  if (state.previewDtoModal) {
    const wObj = (state.previewDtoModal.wedding ?? {}) as Record<string, unknown>;
    const coupleObj = (wObj.couple ?? {}) as Record<string, string>;
    const evs = Array.isArray(wObj.events) ? (wObj.events as Array<Record<string, string>>) : [];
    html += `
      <div class="modal-backdrop" id="preview-modal-backdrop">
        <div class="modal-box">
          <div class="toolbar">
            <h3 style="margin:0">Xem trước nội dung thiệp</h3>
            <button class="btn btn-sm" id="btn-close-preview">Đóng</button>
          </div>
          <div class="banner banner-info">Bản xem trước tổng hợp nội dung sẽ hiển thị cho khách (chưa có mẫu thiệp giao diện khách mời).</div>
          <div class="card" style="background:var(--surface-subtle)">
            <h3 style="margin:0 0 6px">${esc(String(wObj.title ?? ""))}</h3>
            <div><strong>Cô dâu:</strong> ${esc(coupleObj.bride ?? "")} · <strong>Chú rể:</strong> ${esc(coupleObj.groom ?? "")}</div>
            ${coupleObj.brideParents ? `<div class="muted">Nhà gái: ${esc(coupleObj.brideParents)}</div>` : ""}
            ${coupleObj.groomParents ? `<div class="muted">Nhà trai: ${esc(coupleObj.groomParents)}</div>` : ""}
            <div style="margin-top:8px"><strong>Số buổi lễ/tiệc:</strong> ${evs.length}</div>
          </div>
          <details class="advanced-box">
            <summary>Dữ liệu kỹ thuật (JSON)</summary>
            <pre class="code-block">${esc(JSON.stringify(state.previewDtoModal, null, 2))}</pre>
          </details>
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
              ? `<div class="banner banner-warn">Link thử nghiệm (web thiệp khách mời chưa triển khai, chưa gửi tin thật).</div>`
              : ""
          }
          <div class="code-block" style="margin-bottom:12px">${esc(m.inviteUrl)}</div>
          <div class="actions-row">
            <button class="btn btn-primary" id="btn-copy-revealed-link">${icons.copy()} <span>Copy link mời</span></button>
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
                : state.view === "templates"
                  ? renderTemplateLinkView()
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
  if (state.view === "detail" && state.detailTab === "editor" && state.editDraft) {
    applyEditorPreviewStyles(state.editDraft.visualOverrides);
  }
}

/* =========================== EVENT BINDINGS =========================== */

function bindLoginEvents(): void {
  document.getElementById("btn-toggle-login-pw")?.addEventListener("click", () => {
    const emailEl = document.getElementById("login-email") as HTMLInputElement | null;
    const pwEl = document.getElementById("login-password") as HTMLInputElement | null;
    const savedEmail = emailEl?.value ?? "";
    const savedPw = pwEl?.value ?? "";
    state.loginShowPassword = !state.loginShowPassword;
    render();
    const e2 = document.getElementById("login-email") as HTMLInputElement | null;
    const p2 = document.getElementById("login-password") as HTMLInputElement | null;
    if (e2) e2.value = savedEmail;
    if (p2) {
      p2.value = savedPw;
      p2.focus();
    }
  });

  const form = document.getElementById("login-form") as HTMLFormElement | null;
  form?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.loginLoading) return;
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
      state.loginShowPassword = false;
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

async function saveCurrentWeddingDraft(opts?: {
  expectedSessionGen?: number;
  skipReload?: boolean;
}): Promise<SaveDraftOutcome> {
  const wid = state.selectedWeddingId;
  const d = state.editDraft;
  const startDraftVersion = state.draftMutationVersion;
  if (!wid || !d || state.savingDraft) {
    return { ok: false, savedDraftVersion: startDraftVersion, hasNewerEdits: false, abortedByContext: true };
  }
  const reqSessionGen = opts?.expectedSessionGen ?? sessionStore.getGeneration();
  const tplId = d.templateId.trim();
  const tplVer = d.templateVersion.trim() || defaultVersionForTemplateId(tplId);
  const themePayload: Record<string, unknown> = {
    accent: d.accent.trim(),
    background: d.background.trim(),
  };
  if (getEditableSchemaForTemplate(tplId, tplVer)) {
    themePayload.visualOverrides = {
      ...d.visualOverrides,
      schemaVersion: 1,
      templateId: tplId,
      templateVersion: tplVer,
    };
  }
  if (tplId === "champagne-paper" && tplVer === "18.0") {
    themePayload.optionalMusic = d.optionalMusic;
  }
  const payload = {
    title: d.title.trim(),
    timezone: d.timezone.trim(),
    brideName: d.brideName.trim(),
    groomName: d.groomName.trim(),
    templateId: tplId,
    templateVersion: tplVer,
    theme: themePayload,
    draftContent: {
      brideParents: d.brideParents.trim(),
      groomParents: d.groomParents.trim(),
      story: d.story.trim(),
      publicGuestbook: d.publicGuestbook,
    },
  };
  state.savingDraft = true;
  render();
  try {
    await adminApi.patchWedding(wid, payload, { expectedSessionGen: reqSessionGen });
    if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== wid) {
      return { ok: false, savedDraftVersion: startDraftVersion, hasNewerEdits: false, abortedByContext: true };
    }
    const hasNewerEdits = state.draftMutationVersion !== startDraftVersion;
    state.savingDraft = false;
    if (!hasNewerEdits) {
      state.hasUnsavedChanges = false;
    }
    if (!opts?.skipReload) {
      showToast(
        "ok",
        hasNewerEdits
          ? "Đã lưu bản trước đó; bạn vẫn còn thay đổi mới chưa lưu."
          : "Đã lưu bản nháp thành công!",
      );
      if (!hasNewerEdits) {
        await openWeddingDetail(wid, state.detailTab);
      } else {
        render();
      }
    }
    return { ok: true, savedDraftVersion: startDraftVersion, hasNewerEdits };
  } catch (err) {
    if (err instanceof ApiError && err.isAborted) {
      return { ok: false, savedDraftVersion: startDraftVersion, hasNewerEdits: false, abortedByContext: true };
    }
    if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== wid) {
      return { ok: false, savedDraftVersion: startDraftVersion, hasNewerEdits: false, abortedByContext: true };
    }
    state.savingDraft = false;
    showToast("err", formatApiErrorVi(err));
    render();
    return { ok: false, savedDraftVersion: startDraftVersion, hasNewerEdits: false };
  }
}

function bindAppEvents(): void {
  const goDashboard = () => {
    if (!confirmLeaveIfUnsaved()) return;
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
  document.getElementById("nav-side-weddings")?.addEventListener("click", goDashboard);
  document.getElementById("btn-back-dashboard")?.addEventListener("click", goDashboard);
  document.getElementById("btn-back-dashboard-err")?.addEventListener("click", goDashboard);
  document.getElementById("btn-back-from-users")?.addEventListener("click", goDashboard);

  const openCreateModal = () => {
    state.showCreateModal = true;
    state.createError = null;
    state.createForm = emptyCreateForm();
    render();
  };
  document.getElementById("btn-open-create")?.addEventListener("click", openCreateModal);
  document.getElementById("btn-side-create")?.addEventListener("click", openCreateModal);

  const openUsersView = () => {
    if (!confirmLeaveIfUnsaved()) return;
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
  document.getElementById("btn-nav-templates")?.addEventListener("click", () => {
    if (!confirmLeaveIfUnsaved()) return;
    detailAbort?.abort();
    tabAbort?.abort();
    state.view = "templates";
    if (!state.attachTargetWeddingId) {
      const firstEditable = state.weddings.find((w) => !isWeddingLockedForEdit(w.lifecycleState));
      if (firstEditable) state.attachTargetWeddingId = firstEditable.id;
    }
    render();
  });
  document.getElementById("btn-back-from-templates")?.addEventListener("click", goDashboard);

  const tplInput = document.getElementById("tpl-link-input") as HTMLInputElement | null;
  tplInput?.addEventListener("input", () => {
    state.templateLinkInput = tplInput.value;
    state.templateLinkError = null;
    // Immediately invalidate stale recognition & disable Create/Attach buttons when input changes
    state.resolvedTemplate = null;
    const createBtn = document.getElementById("btn-create-with-tpl") as HTMLButtonElement | null;
    const attachBtn = document.getElementById("btn-attach-tpl-wedding") as HTMLButtonElement | null;
    if (createBtn) createBtn.disabled = true;
    if (attachBtn) attachBtn.disabled = true;
  });

  document.getElementById("btn-fill-wb05-url")?.addEventListener("click", () => {
    const wb05 = REGISTERED_TEMPLATES.find((t) => t.id === "noir-editorial")!;
    state.templateLinkInput = wb05.canonicalPreviewUrl;
    state.templateLinkError = null;
    state.resolvedTemplate = wb05;
    render();
  });

  document.getElementById("template-link-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const res = resolveRegisteredTemplateInput(state.templateLinkInput);
    if (!res.ok) {
      state.resolvedTemplate = null;
      state.templateLinkError = res.reason;
      render();
      return;
    }
    state.templateLinkError = null;
    state.resolvedTemplate = res.entry;
    if (!state.attachTargetWeddingId) {
      const firstEditable = state.weddings.find((w) => !isWeddingLockedForEdit(w.lifecycleState));
      if (firstEditable) state.attachTargetWeddingId = firstEditable.id;
    }
    showToast("ok", `Đã nhận diện mẫu ${res.entry.name}`);
    render();
  });

  document.getElementById("btn-create-with-tpl")?.addEventListener("click", () => {
    const liveInput =
      (document.getElementById("tpl-link-input") as HTMLInputElement | null)?.value ??
      state.templateLinkInput;
    const check = validateTemplateLinkAction(liveInput);
    if (!check.ok) {
      state.resolvedTemplate = null;
      state.templateLinkError = check.reason;
      render();
      return;
    }
    state.resolvedTemplate = check.entry;
    state.createForm = {
      ...emptyCreateForm(),
      templateId: check.entry.id,
      templateVersion: check.entry.version,
    };
    state.createError = null;
    state.showCreateModal = true;
    render();
  });

  const attachSel = document.getElementById("tpl-attach-wedding-select") as HTMLSelectElement | null;
  attachSel?.addEventListener("change", () => {
    state.attachTargetWeddingId = attachSel.value;
  });

  document.getElementById("btn-attach-tpl-wedding")?.addEventListener("click", async () => {
    const liveInput =
      (document.getElementById("tpl-link-input") as HTMLInputElement | null)?.value ??
      state.templateLinkInput;
    const check = validateTemplateLinkAction(liveInput);
    if (!check.ok) {
      state.resolvedTemplate = null;
      state.templateLinkError = check.reason;
      render();
      return;
    }
    const resolved = check.entry;
    const targetId =
      (document.getElementById("tpl-attach-wedding-select") as HTMLSelectElement | null)?.value ||
      state.attachTargetWeddingId;
    if (!targetId || state.attachingTemplate) return;
    const reqSessionGen = sessionStore.getGeneration();
    state.attachingTemplate = true;
    render();
    try {
      await adminApi.patchWedding(
        targetId,
        { templateId: resolved.id, templateVersion: resolved.version },
        { expectedSessionGen: reqSessionGen },
      );
      if (reqSessionGen !== sessionStore.getGeneration()) return;
      state.attachingTemplate = false;
      showToast("ok", `Đã gắn mẫu ${resolved.name} vào thiệp!`);
      await openWeddingDetail(targetId, "appearance");
    } catch (err) {
      if (reqSessionGen !== sessionStore.getGeneration()) return;
      state.attachingTemplate = false;
      showToast("err", formatApiErrorVi(err));
      render();
    }
  });

  document.getElementById("btn-nav-users")?.addEventListener("click", openUsersView);
  document.getElementById("btn-mobile-users")?.addEventListener("click", openUsersView);

  const doLogout = async () => {
    if (!confirmLeaveIfUnsaved()) return;
    abortAllInFlight();
    state = initialState();
    render();
    await adminApi.logout();
  };
  document.getElementById("btn-logout")?.addEventListener("click", doLogout);
  document.getElementById("btn-mobile-logout")?.addEventListener("click", doLogout);

  // Create Studio User form
  const cuEmail = document.getElementById("cu-email") as HTMLInputElement | null;
  const cuName = document.getElementById("cu-name") as HTMLInputElement | null;
  const cuPass = document.getElementById("cu-password") as HTMLInputElement | null;
  const cuRole = document.getElementById("cu-role") as HTMLSelectElement | null;
  const cuConfirm = document.getElementById("cu-confirm") as HTMLInputElement | null;

  cuEmail?.addEventListener("input", () => { state.userForm.email = cuEmail.value; });
  cuName?.addEventListener("input", () => { state.userForm.displayName = cuName.value; });
  cuPass?.addEventListener("input", () => { state.userForm.password = cuPass.value; });
  cuRole?.addEventListener("change", () => { state.userForm.role = cuRole.value as StudioRole; });
  cuConfirm?.addEventListener("change", () => {
    state.userForm.confirmed = cuConfirm.checked;
    render();
  });
  document.getElementById("btn-toggle-cu-pw")?.addEventListener("click", () => {
    state.userForm.showPassword = !state.userForm.showPassword;
    render();
  });

  document.getElementById("create-user-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.userCreateLoading) return;
    const reqSessionGen = sessionStore.getGeneration();
    const email = (document.getElementById("cu-email") as HTMLInputElement).value.trim();
    const displayName = (document.getElementById("cu-name") as HTMLInputElement).value.trim();
    const password = (document.getElementById("cu-password") as HTMLInputElement).value;
    const role = (document.getElementById("cu-role") as HTMLSelectElement).value as StudioRole;
    const confirmed = (document.getElementById("cu-confirm") as HTMLInputElement).checked;
    state.userForm = { email, displayName, password, showPassword: state.userForm.showPassword, role, confirmed };

    if (!confirmed) {
      state.userCreateError = "Vui lòng tick xác nhận trước khi tạo tài khoản.";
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
      showToast("ok", `Đã tạo tài khoản ${res.user.email}`);
      render();
    } catch (err) {
      if (reqSessionGen !== sessionStore.getGeneration()) return;
      state.userCreateLoading = false;
      state.userCreateError = formatApiErrorVi(err);
      render();
    }
  });

  // Dashboard search & filter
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
  document.querySelectorAll<HTMLElement>("[data-open-wedding]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.openWedding;
      if (id) void openWeddingDetail(id, "couple");
    });
  });

  // Create Wedding modal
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
  cwBride?.addEventListener("input", () => { state.createForm.brideName = cwBride.value; });
  cwGroom?.addEventListener("input", () => { state.createForm.groomName = cwGroom.value; });
  cwBrideParents?.addEventListener("input", () => { state.createForm.brideParents = cwBrideParents.value; });
  cwGroomParents?.addEventListener("input", () => { state.createForm.groomParents = cwGroomParents.value; });
  cwStory?.addEventListener("input", () => { state.createForm.story = cwStory.value; });
  cwTz?.addEventListener("input", () => { state.createForm.timezone = cwTz.value; });
  cwRet?.addEventListener("input", () => { state.createForm.retentionDays = cwRet.value; });

  document.getElementById("create-wedding-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (state.createLoading) return;
    const reqSessionGen = sessionStore.getGeneration();

    const title = (document.getElementById("cw-title") as HTMLInputElement).value.trim();
    const rawSlug = (document.getElementById("cw-slug") as HTMLInputElement).value.trim();
    const slug = rawSlug || slugify(title) || `thiep-${crypto.randomUUID().slice(0, 6)}`;
    const brideName = (document.getElementById("cw-bride") as HTMLInputElement).value.trim();
    const groomName = (document.getElementById("cw-groom") as HTMLInputElement).value.trim();
    const brideParents = (document.getElementById("cw-bride-parents") as HTMLInputElement).value.trim();
    const groomParents = (document.getElementById("cw-groom-parents") as HTMLInputElement).value.trim();
    const story = (document.getElementById("cw-story") as HTMLTextAreaElement).value.trim();
    const timezone = (document.getElementById("cw-timezone") as HTMLInputElement).value.trim();
    const templateId = (document.getElementById("cw-template") as HTMLInputElement)?.value.trim() || DEFAULT_TEMPLATE_ID;
    const templateVersion =
      (document.getElementById("cw-template-version") as HTMLInputElement)?.value.trim() ||
      defaultVersionForTemplateId(templateId);
    if (!hasGuestRendererForTemplate(templateId, templateVersion)) {
      state.createError = `Mẫu ${templateId} (v${templateVersion}) chưa có trình hiển thị khách mời. Hãy chọn WB-05 · Noir Editorial (V14).`;
      render();
      return;
    }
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
      templateVersion,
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
        templateVersion,
        theme: { accent: "#9F2B48", background: "#FAF6F1" },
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
      await openWeddingDetail(created.wedding.id, "couple");
    } catch (err) {
      if (reqSessionGen !== sessionStore.getGeneration()) return;
      state.createLoading = false;
      state.createError = formatApiErrorVi(err);
      render();
    }
  });

  // Detail tabs & unified header action bar
  const wid = state.selectedWeddingId;

  document.querySelectorAll<HTMLElement>("[data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.tab as DetailTab;
      if (!wid || !tab || tab === state.detailTab) return;
      if (!confirmLeaveIfUnsaved()) return;
      state.hasUnsavedChanges = false;
      if (state.detail) state.editDraft = draftFromDetail(state.detail);
      state.detailTab = tab;
      render();
      void loadTabData(wid, tab);
    });
  });

  document.getElementById("btn-header-save")?.addEventListener("click", () => {
    void saveCurrentWeddingDraft();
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
    if (!wid || state.publishingWedding || state.savingDraft) return;
    if (
      state.editDraft &&
      !hasGuestRendererForTemplate(state.editDraft.templateId, state.editDraft.templateVersion)
    ) {
      showToast(
        "err",
        "Mẫu thiệp hiện tại chưa có trình hiển thị khách mời. Hãy chọn WB-05 · Noir Editorial (V14) trước khi phát hành.",
      );
      return;
    }
    // Capture session + wedding context BEFORE any await (Dot UI Polish P0 fix)
    const startSessionGen = sessionStore.getGeneration();
    const targetWid = wid;
    const isContextStillValid = () =>
      sessionStore.getGeneration() === startSessionGen && state.selectedWeddingId === targetWid;

    state.publishingWedding = true;
    render();
    try {
      const outcome = await executePublishWeddingGuarded(
        {
          weddingId: targetWid,
          startSessionGen,
          hasUnsavedChanges: state.hasUnsavedChanges,
        },
        {
          isContextStillValid,
          getDraftVersion: () => state.draftMutationVersion,
          saveDraft: (_w, expectedGen) =>
            saveCurrentWeddingDraft({ expectedSessionGen: expectedGen, skipReload: true }),
          publishFn: (wId, expectedGen) =>
            adminApi.publishWedding(wId, { expectedSessionGen: expectedGen }),
        },
      );
      if (!isContextStillValid()) return;
      state.publishingWedding = false;
      if (outcome.status === "published") {
        if (outcome.hasNewerEditsAfterPublish) {
          showToast(
            "ok",
            "Đã phát hành bản trước đó; các chỉnh sửa mới của bạn vẫn được giữ nguyên (chưa tự phát hành).",
          );
          await openWeddingDetail(targetWid, state.detailTab, { preserveDirtyDraft: true });
        } else {
          showToast("ok", `Đã phát hành thiệp (hạn sử dụng tới ${formatVnDatetime(outcome.result.expiresAt)})`);
          await openWeddingDetail(targetWid, state.detailTab);
        }
      } else if (outcome.status === "newer_edits_pending") {
        showToast("err", "Phát hiện chỉnh sửa mới trong lúc đang lưu. Vui lòng kiểm tra rồi bấm Phát hành lại.");
        render();
      } else {
        render();
      }
    } catch (err) {
      if (err instanceof ApiError && err.isAborted) return;
      if (!isContextStillValid()) return;
      state.publishingWedding = false;
      showToast("err", formatApiErrorVi(err));
      render();
    }
  });

  // Couple form dirty tracking
  const markDirty = () => {
    state.draftMutationVersion += 1;
    if (!state.hasUnsavedChanges) {
      state.hasUnsavedChanges = true;
      const pill = document.querySelector(".unsaved-pill");
      if (!pill) {
        const meta = document.querySelector(".detail-header-meta");
        meta?.insertAdjacentHTML("beforeend", `<span class="unsaved-pill">Có thay đổi chưa lưu</span>`);
      }
    }
  };

  const bindEditInput = (id: string, key: keyof EditWeddingDraft) => {
    const el = document.getElementById(id) as HTMLInputElement | HTMLTextAreaElement | null;
    el?.addEventListener("input", () => {
      if (!state.editDraft) return;
      (state.editDraft as unknown as Record<string, unknown>)[key] = el.value;
      markDirty();
    });
  };
  bindEditInput("ew-title", "title");
  bindEditInput("ew-bride", "brideName");
  bindEditInput("ew-groom", "groomName");
  bindEditInput("ew-bride-parents", "brideParents");
  bindEditInput("ew-groom-parents", "groomParents");
  bindEditInput("ew-story", "story");
  bindEditInput("ap-accent", "accent");
  bindEditInput("ap-bg", "background");

  const apTemplate = document.getElementById("ap-template") as HTMLSelectElement | null;
  apTemplate?.addEventListener("change", () => {
    if (!state.editDraft) return;
    state.editDraft.templateId = apTemplate.value;
    state.editDraft.templateVersion = defaultVersionForTemplateId(apTemplate.value);
    markDirty();
    render();
  });
  const apGuestbook = document.getElementById("ap-guestbook") as HTMLInputElement | null;
  apGuestbook?.addEventListener("change", () => {
    if (!state.editDraft) return;
    state.editDraft.publicGuestbook = apGuestbook.checked;
    markDirty();
  });

  document.getElementById("edit-wedding-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    await saveCurrentWeddingDraft();
  });
  document.getElementById("appearance-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    await saveCurrentWeddingDraft();
  });

  // Schedule tab event form
  const evTitleEl = document.getElementById("ev-title") as HTMLInputElement | null;
  const evSlugEl = document.getElementById("ev-slug") as HTMLInputElement | null;
  evTitleEl?.addEventListener("input", () => {
    if (evSlugEl && !evSlugEl.dataset.touched) {
      evSlugEl.value = slugify(evTitleEl.value);
    }
  });
  evSlugEl?.addEventListener("input", () => {
    evSlugEl.dataset.touched = "1";
  });

  document.getElementById("add-event-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!wid) return;
    const reqSessionGen = sessionStore.getGeneration();
    const targetWid = wid;
    const title = (document.getElementById("ev-title") as HTMLInputElement).value.trim();
    const rawSlug = (document.getElementById("ev-slug") as HTMLInputElement).value.trim();
    const rawDt = (document.getElementById("ev-datetime") as HTMLInputElement).value.trim();
    const localDatetime = rawDt.length === 16 ? `${rawDt}:00` : rawDt;
    const mapsVal = (document.getElementById("ev-maps") as HTMLInputElement).value.trim();
    const lunarVal = (document.getElementById("ev-lunar") as HTMLInputElement).value.trim();
    try {
      await adminApi.upsertEvent(targetWid, {
        slug: rawSlug || slugify(title) || `su-kien-${(state.detail?.events.length ?? 0) + 1}`,
        side: (document.getElementById("ev-side") as HTMLSelectElement).value as "groom" | "bride" | "both",
        title,
        localDatetime,
        timezone: state.detail?.wedding.timezone ?? "Asia/Ho_Chi_Minh",
        venue: (document.getElementById("ev-venue") as HTMLInputElement).value.trim(),
        address: (document.getElementById("ev-address") as HTMLInputElement).value.trim(),
        mapsUrl: mapsVal || null,
        lunarDateDisplay: lunarVal || null,
        sortOrder: (state.detail?.events.length ?? 0) + 1,
      });
      if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== targetWid) return;
      showToast("ok", "Đã lưu lịch cưới & địa điểm!");
      await openWeddingDetail(targetWid, "schedule");
    } catch (err) {
      if (reqSessionGen !== sessionStore.getGeneration()) return;
      showToast("err", formatApiErrorVi(err));
    }
  });

  // Expiry tab
  document.querySelectorAll<HTMLElement>("[data-pick-extend]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.extendDaysDraft = Number(btn.dataset.pickExtend) || 7;
      render();
    });
  });
  const extDaysInput = document.getElementById("ext-days") as HTMLInputElement | null;
  extDaysInput?.addEventListener("input", () => {
    state.extendDaysDraft = Math.max(1, Number(extDaysInput.value) || 1);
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
      showToast("ok", `Đã gia hạn +${days} ngày (hạn mới: ${formatVnDatetime(res.expiresAt)})`);
      await openWeddingDetail(targetWid, "expiry");
    } catch (err) {
      if (reqSessionGen !== sessionStore.getGeneration()) return;
      showToast("err", formatApiErrorVi(err));
    }
  });

  const exactDtInput = document.getElementById("exact-vn-dt") as HTMLInputElement | null;
  exactDtInput?.addEventListener("change", () => {
    state.exactVnDatetimeDraft = exactDtInput.value;
    render();
  });
  const confirmShortenInput = document.getElementById("confirm-shorten") as HTMLInputElement | null;
  confirmShortenInput?.addEventListener("change", () => {
    state.confirmShortenChecked = confirmShortenInput.checked;
    render();
  });

  document.getElementById("exact-expiry-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!wid || !state.detail) return;
    const reqSessionGen = sessionStore.getGeneration();
    const targetWid = wid;
    const vnLocalVal = (document.getElementById("exact-vn-dt") as HTMLInputElement).value;
    const expiresAt = vnDatetimeLocalToIso(vnLocalVal);
    const confirmShorten = (document.getElementById("confirm-shorten") as HTMLInputElement).checked;
    try {
      const res = await adminApi.updateExpiry(targetWid, {
        expiresAt,
        confirmShorten,
        expectedVersion: state.detail.wedding.expiryVersion,
      });
      if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== targetWid) return;
      showToast("ok", `Đã cập nhật thời hạn thiệp: ${formatVnDatetime(res.expiresAt)}`);
      await openWeddingDetail(targetWid, "expiry");
    } catch (err) {
      if (reqSessionGen !== sessionStore.getGeneration()) return;
      showToast("err", formatApiErrorVi(err));
    }
  });

  // Guests tab: CSV 3-step import + manual guest + pagination + share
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
  csvArea?.addEventListener("change", () => {
    render();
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
  csvIdem?.addEventListener("input", () => { state.csvIdempotencyKey = csvIdem.value; });

  document.getElementById("btn-download-sample-csv")?.addEventListener("click", () => {
    downloadSampleCsvFile(state.detail?.events[0]?.slug ?? "tiec-chinh");
    showToast("ok", "Đã tải file CSV mẫu về máy.");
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

    const prepared = await readCsvFileGuarded(async () => sampleCsv, sha256ShortHex, targetWid, isStillValid);
    if (!prepared) return;
    state.csvText = prepared.csvText;
    state.csvFileName = "3-khach-mau-thu.csv";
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
    const fileName = file.name;
    const isStillValid = () =>
      myCsvOp === csvOpGen &&
      reqSessionGen === sessionStore.getGeneration() &&
      state.selectedWeddingId === targetWid &&
      state.detailTab === targetTab;

    const prepared = await readCsvFileGuarded(() => file.text(), sha256ShortHex, targetWid, isStillValid);
    if (!prepared) return;
    state.csvText = prepared.csvText;
    state.csvFileName = fileName;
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
    if (!wid || !state.csvText.trim() || state.csvLoading) return;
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
      showToast("err", "Vui lòng bấm Kiểm tra danh sách trước khi xác nhận tạo link.");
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
          ? "Danh sách này đã được nhập — không tạo trùng khách!"
          : `Đã tạo link mời cho ${outcome.result.invites.length} khách!`,
      );
      await loadTabData(targetWid, "guests");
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

  // Manual 1-guest add (uses existing Core /import/commit cleanly!)
  document.getElementById("manual-guest-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!wid || !state.detail || state.manualGuestLoading) return;
    const reqSessionGen = sessionStore.getGeneration();
    const targetWid = wid;
    const name = (document.getElementById("mg-name") as HTMLInputElement).value.trim().replace(/[,"\r\n]/g, " ");
    const salutation = (document.getElementById("mg-salutation") as HTMLInputElement).value.trim().replace(/[,"\r\n]/g, " ");
    const limit = Math.min(20, Math.max(1, Number((document.getElementById("mg-limit") as HTMLInputElement).value) || 2));
    const eventSlugs = state.detail.events.map((ev) => ev.slug).join("|");
    const singleCsv = `display_name,salutation,party_size_limit,event_slugs\n${name},${salutation},${limit},${eventSlugs}`;

    state.manualGuestLoading = true;
    render();
    try {
      await adminApi.commitCsv(
        targetWid,
        {
          csv: singleCsv,
          idempotencyKey: `manual-${crypto.randomUUID().slice(0, 12)}`,
          duplicateStrategy: "create_separate",
        },
        { expectedSessionGen: reqSessionGen },
      );
      if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== targetWid) return;
      state.manualGuestLoading = false;
      showToast("ok", `Đã thêm khách ${name} và tạo link mời!`);
      await loadTabData(targetWid, "guests");
    } catch (err) {
      if (reqSessionGen !== sessionStore.getGeneration()) return;
      state.manualGuestLoading = false;
      showToast("err", formatApiErrorVi(err));
      render();
    }
  });

  const shareTpl = document.getElementById("share-template") as HTMLTextAreaElement | null;
  shareTpl?.addEventListener("input", () => { state.shareTemplate = shareTpl.value; });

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
        showToast("err", "Chưa có khách nào có link mời đang hoạt động.");
        return;
      }
      const res = await adminApi.previewDeliveries(targetWid, inviteIds, templateSnapshot, {
        expectedSessionGen: reqSessionGen,
        shouldAbort,
      });
      if (shouldAbort()) return;
      state.deliveryPreviews = res.previews;
      showToast("ok", `Đã tạo ${res.previews.length} lời mời sẵn sàng copy.`);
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
        await loadTabData(targetWid, "guests");
      } catch (err) {
        if (reqSessionGen !== sessionStore.getGeneration()) return;
        showToast("err", formatApiErrorVi(err));
      }
    });
  });

  // Guest list pagination & invite actions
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
          state.revealedLinkModal = { inviteId: res.invite.inviteId, inviteUrl: res.invite.inviteUrl, guestName };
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
        showToast("ok", "Đã đổi link mời mới (phản hồi của khách vẫn được giữ nguyên).");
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
        showToast("ok", "Đã tạo link mời mới!");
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

  // Quick filter for expiring soon from KPI strip
  document.getElementById("btn-kpi-expiring")?.addEventListener("click", () => {
    state.statusFilter = state.statusFilter === "expiring_soon" ? "all" : "expiring_soon";
    render();
  });

  // Responses sub-tabs, real pagination & single export menu
  document.querySelectorAll<HTMLElement>("[data-resp-subtab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.responseSubTab = btn.dataset.respSubtab as ResponseSubTab;
      render();
    });
  });
  document.getElementById("btn-rsvps-prev")?.addEventListener("click", () => {
    if (wid && state.rsvpsPage > 1) {
      state.rsvpsPage -= 1;
      void loadTabData(wid, "responses");
    }
  });
  document.getElementById("btn-rsvps-next")?.addEventListener("click", () => {
    if (wid) {
      state.rsvpsPage += 1;
      void loadTabData(wid, "responses");
    }
  });
  document.getElementById("btn-wishes-prev")?.addEventListener("click", () => {
    if (wid && state.wishesPage > 1) {
      state.wishesPage -= 1;
      void loadTabData(wid, "responses");
    }
  });
  document.getElementById("btn-wishes-next")?.addEventListener("click", () => {
    if (wid) {
      state.wishesPage += 1;
      void loadTabData(wid, "responses");
    }
  });
  const expSel = document.getElementById("export-type-select") as HTMLSelectElement | null;
  expSel?.addEventListener("change", () => {
    state.exportTypeSelected = expSel.value as "guests" | "rsvps" | "wishes";
  });
  document.getElementById("btn-export-selected")?.addEventListener("click", async () => {
    if (!wid) return;
    const reqSessionGen = sessionStore.getGeneration();
    const type = state.exportTypeSelected;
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

  // Extra modals
  bindVisualEditorEvents(wid, markDirty);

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

function captureEditorSnapshot(): EditorHistorySnapshot | null {
  if (!state.editDraft) return null;
  return {
    brideName: state.editDraft.brideName,
    groomName: state.editDraft.groomName,
    story: state.editDraft.story,
    visualOverrides: structuredClone(state.editDraft.visualOverrides),
  };
}

function applyEditorSnapshot(snap: EditorHistorySnapshot): void {
  if (!state.editDraft) return;
  state.editDraft.brideName = snap.brideName;
  state.editDraft.groomName = snap.groomName;
  state.editDraft.story = snap.story;
  state.editDraft.visualOverrides = structuredClone(snap.visualOverrides);
}

function bindVisualEditorEvents(wid: string | null, markDirty: () => void): void {
  if (activeEditorPasteHandler) {
    document.removeEventListener("paste", activeEditorPasteHandler);
    activeEditorPasteHandler = null;
  }
  if (state.view !== "detail" || state.detailTab !== "editor" || !state.editDraft || !wid) return;
  if (state.detail) hydrateEditorMediaBlobs(state.detail);
  const draft = state.editDraft;

  const pushUndo = () => {
    const snap = captureEditorSnapshot();
    if (snap) editorUndoStack.push(snap);
  };

  // Viewport width switcher (360 / 390 / 430px)
  document.querySelectorAll<HTMLElement>("[data-preview-width]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const w = Number(btn.dataset.previewWidth) as 360 | 390 | 430;
      if (w === 360 || w === 390 || w === 430) {
        state.editorPreviewWidth = w;
        render();
      }
    });
  });

  // Manual single-shot retry for failed media previews (zero automatic infinite loop)
  document.getElementById("btn-editor-retry-media")?.addEventListener("click", () => {
    if (!state.detail) return;
    editorMediaHydrator.clearErrorsForWedding(sessionStore.getGeneration(), state.detail.wedding.id);
    hydrateEditorMediaBlobs(state.detail);
    render();
  });

  // Left section selection
  document.querySelectorAll<HTMLElement>("[data-editor-section]").forEach((btn) => {
    if (btn.dataset.editorSlot) return;
    btn.addEventListener("click", () => {
      const secId = btn.dataset.editorSection!;
      state.editorSectionId = secId;
      state.editorSlotKey = null;
      render();
      const targetBlock = document.querySelector(`[data-ed-block="${secId}"]`);
      targetBlock?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  });

  // Direct click on slot (left list OR phone preview canvas)
  document.querySelectorAll<HTMLElement>("[data-editor-slot]").forEach((el) => {
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      const slotKey = el.dataset.editorSlot as TextSlotKey | ImageSlotKey;
      state.editorSlotKey = slotKey;
      if (el.dataset.editorSection) {
        state.editorSectionId = el.dataset.editorSection;
      } else {
        const block = el.closest<HTMLElement>("[data-ed-block]");
        if (block?.dataset.edBlock) state.editorSectionId = block.dataset.edBlock;
      }
      render();
    });
  });

  document.getElementById("btn-editor-goto-schedule")?.addEventListener("click", () => {
    state.detailTab = "schedule";
    render();
  });

  // Optional per-wedding audio upload & disable (Champagne V18)
  const audioInput = document.getElementById("ed-upload-audio") as HTMLInputElement | null;
  audioInput?.addEventListener("change", async () => {
    const file = audioInput.files?.[0];
    audioInput.value = "";
    if (!file || state.editorUploadingAudio) return;
    if (file.size <= 0 || file.size > 1024 * 1024) {
      showToast("err", "Dung lượng nhạc vượt quá giới hạn 1 MB (khuyến nghị đoạn nhạc ~20 giây).");
      return;
    }
    const reqSessionGen = sessionStore.getGeneration();
    const targetWid = wid;
    const opGen = ++editorUploadOpGen;
    state.editorUploadingAudio = true;
    render();
    try {
      const res = await adminApi.uploadAudioFile(targetWid, file, { expectedSessionGen: reqSessionGen });
      if (
        opGen !== editorUploadOpGen ||
        reqSessionGen !== sessionStore.getGeneration() ||
        state.selectedWeddingId !== targetWid ||
        !state.editDraft
      ) {
        return;
      }
      state.editDraft.optionalMusic = {
        enabled: true,
        mediaId: res.media.id,
        url: res.media.url,
        durationSeconds: 20,
      };
      markDirty();
      state.editorUploadingAudio = false;
      showToast("ok", `Đã tải nhạc nền riêng (${Math.ceil(res.byteSize / 1024)} KB) — bấm Lưu nháp & Phát hành để áp dụng.`);
      render();
    } catch (err) {
      if (opGen !== editorUploadOpGen || reqSessionGen !== sessionStore.getGeneration()) return;
      state.editorUploadingAudio = false;
      showToast("err", formatApiErrorVi(err));
      render();
    }
  });

  document.getElementById("btn-editor-disable-music")?.addEventListener("click", () => {
    draft.optionalMusic = { enabled: false };
    markDirty();
    showToast("ok", "Đã tắt nhạc nền (trở về mặc định im lặng).");
    render();
  });

  // Undo / Redo
  document.getElementById("btn-editor-undo")?.addEventListener("click", () => {
    const cur = captureEditorSnapshot();
    if (!cur) return;
    const prev = editorUndoStack.undo(cur);
    if (!prev) return;
    applyEditorSnapshot(prev);
    markDirty();
    render();
  });

  document.getElementById("btn-editor-redo")?.addEventListener("click", () => {
    const cur = captureEditorSnapshot();
    if (!cur) return;
    const next = editorUndoStack.redo(cur);
    if (!next) return;
    applyEditorSnapshot(next);
    markDirty();
    render();
  });

  // Reset all visual overrides to template defaults
  document.getElementById("btn-editor-reset-all")?.addEventListener("click", () => {
    pushUndo();
    draft.visualOverrides = createEmptyVisualOverrides(draft.templateId, draft.templateVersion);
    markDirty();
    showToast("ok", "Đã khôi phục toàn bộ kiểu chữ và khung ảnh về mặc định của mẫu.");
    render();
  });

  const activeSlot = state.editorSlotKey;
  if (!activeSlot) return;

  const isImageSlot =
    activeSlot === "hero" ||
    activeSlot === "arch" ||
    activeSlot === "hero.photo" ||
    activeSlot === "venue.photo" ||
    activeSlot === "hands.photo" ||
    activeSlot.startsWith("gallery-");

  // Reset single selected slot
  document.getElementById("btn-editor-reset-slot")?.addEventListener("click", () => {
    pushUndo();
    if (isImageSlot) {
      delete draft.visualOverrides.imageSlots[activeSlot as ImageSlotKey];
    } else {
      delete draft.visualOverrides.textSlots[activeSlot as TextSlotKey];
    }
    markDirty();
    render();
  });

  if (!isImageSlot) {
    const textKey = activeSlot as TextSlotKey;
    const ensureTextSlot = () => {
      if (!draft.visualOverrides.textSlots[textKey]) {
        draft.visualOverrides.textSlots[textKey] = {};
      }
      return draft.visualOverrides.textSlots[textKey]!;
    };

    const textEl = document.getElementById("ed-text-value") as HTMLInputElement | HTMLTextAreaElement | null;
    let textUndoPushed = false;
    textEl?.addEventListener("input", () => {
      if (!textUndoPushed) {
        pushUndo();
        textUndoPushed = true;
      }
      const val = textEl.value;
      if (textKey === "hero.groom" || textKey === "couple.groom") {
        draft.groomName = val;
      } else if (textKey === "hero.bride" || textKey === "couple.bride") {
        draft.brideName = val;
      } else if (textKey === "names.story" || textKey === "welcome.copy") {
        draft.story = val;
      } else {
        ensureTextSlot().customText = val;
      }
      markDirty();
      // Live update preview nodes without losing input focus
      const groomUpper = (draft.groomName || "CHÚ RỂ").trim().toUpperCase();
      const brideUpper = (draft.brideName || "CÔ DÂU").trim().toUpperCase();
      const pairUpper = `${groomUpper} & ${brideUpper}`;
      if (
        textKey === "hero.groom" ||
        textKey === "hero.bride" ||
        textKey === "couple.groom" ||
        textKey === "couple.bride"
      ) {
        const topEl = document.querySelector('[data-ed-text-slot="hero.groom"]');
        const botEl = document.querySelector('[data-ed-text-slot="hero.bride"]');
        const cGroom = document.querySelector('[data-ed-text-slot="couple.groom"]');
        const cBride = document.querySelector('[data-ed-text-slot="couple.bride"]');
        const cSign = document.querySelector("[data-ed-champagne-sign]");
        const marq = document.querySelector(".ed-wb-marquee");
        const oval = document.querySelector(".ed-wb-oval-couple");
        const foot = document.querySelector(".ed-wb-footer strong");
        if (topEl) topEl.textContent = groomUpper;
        if (botEl) botEl.textContent = brideUpper;
        if (cGroom) cGroom.textContent = draft.groomName.trim() || "Chú rể";
        if (cBride) cBride.textContent = draft.brideName.trim() || "Cô dâu";
        if (cSign) cSign.textContent = `${draft.groomName.trim() || "Chú rể"} & ${draft.brideName.trim() || "Cô dâu"}`;
        if (marq) marq.textContent = `${pairUpper} · ${pairUpper}`;
        if (oval) oval.textContent = pairUpper;
        if (foot && !cSign) foot.textContent = pairUpper;
      } else {
        const node = document.querySelector(`[data-ed-text-slot="${textKey}"]`);
        if (node) node.textContent = val;
      }
    });

    const fontSel = document.getElementById("ed-font-family") as HTMLSelectElement | null;
    fontSel?.addEventListener("change", () => {
      pushUndo();
      ensureTextSlot().fontFamily = fontSel.value as EditorFontChoice;
      markDirty();
      render();
    });

    const scaleEl = document.getElementById("ed-font-scale") as HTMLInputElement | null;
    scaleEl?.addEventListener("change", () => {
      pushUndo();
      ensureTextSlot().fontSizeScale = clampNumber(Number(scaleEl.value), 0.75, 1.35);
      markDirty();
      render();
    });

    document.querySelectorAll<HTMLElement>("[data-ed-color]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const hex = btn.dataset.edColor;
        if (!hex) return;
        pushUndo();
        ensureTextSlot().color = hex;
        markDirty();
        render();
      });
    });

    document.querySelectorAll<HTMLElement>("[data-ed-align]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const align = btn.dataset.edAlign as EditorTextAlign;
        pushUndo();
        ensureTextSlot().align = align;
        markDirty();
        render();
      });
    });

    const offXEl = document.getElementById("ed-off-x") as HTMLInputElement | null;
    offXEl?.addEventListener("change", () => {
      pushUndo();
      ensureTextSlot().offsetX = clampNumber(Number(offXEl.value), -24, 24);
      markDirty();
      render();
    });

    const offYEl = document.getElementById("ed-off-y") as HTMLInputElement | null;
    offYEl?.addEventListener("change", () => {
      pushUndo();
      ensureTextSlot().offsetY = clampNumber(Number(offYEl.value), -24, 24);
      markDirty();
      render();
    });
  } else {
    const imgKey = activeSlot as ImageSlotKey;
    const ensureImgSlot = () => {
      if (!draft.visualOverrides.imageSlots[imgKey]) {
        draft.visualOverrides.imageSlots[imgKey] = {
          mode: "unset",
          posX: 50,
          posY: 50,
          zoom: 1,
          rotate: 0,
        };
      }
      return draft.visualOverrides.imageSlots[imgKey]!;
    };

    const imgSel = document.getElementById("ed-img-select") as HTMLSelectElement | null;
    imgSel?.addEventListener("change", () => {
      pushUndo();
      const val = imgSel.value;
      const prev = draft.visualOverrides.imageSlots[imgKey];
      const posX = prev?.posX ?? 50;
      const posY = prev?.posY ?? 50;
      const zoom = prev?.zoom ?? 1;
      const rotate = prev?.rotate ?? 0;
      if (val === "__default__") {
        if (posX === 50 && posY === 50 && zoom === 1 && rotate === 0) {
          delete draft.visualOverrides.imageSlots[imgKey];
        } else {
          draft.visualOverrides.imageSlots[imgKey] = { mode: "unset", posX, posY, zoom, rotate };
        }
      } else if (val === "__cleared__") {
        draft.visualOverrides.imageSlots[imgKey] = { mode: "cleared" };
      } else {
        const found = state.detail?.media.find((m) => m.visibility === "public" && m.id === val);
        if (found) {
          draft.visualOverrides.imageSlots[imgKey] = {
            mode: "selected",
            mediaId: found.id,
            url: found.url,
            alt: found.alt,
            posX,
            posY,
            zoom,
            rotate,
          };
        }
      }
      markDirty();
      render();
    });

    const zoomEl = document.getElementById("ed-img-zoom") as HTMLInputElement | null;
    zoomEl?.addEventListener("change", () => {
      pushUndo();
      ensureImgSlot().zoom = clampNumber(Number(zoomEl.value), 1, 2);
      markDirty();
      render();
    });

    const posXEl = document.getElementById("ed-img-posx") as HTMLInputElement | null;
    posXEl?.addEventListener("change", () => {
      pushUndo();
      ensureImgSlot().posX = clampNumber(Number(posXEl.value), 0, 100);
      markDirty();
      render();
    });

    const posYEl = document.getElementById("ed-img-posy") as HTMLInputElement | null;
    posYEl?.addEventListener("change", () => {
      pushUndo();
      ensureImgSlot().posY = clampNumber(Number(posYEl.value), 0, 100);
      markDirty();
      render();
    });

    const rotateEl = document.getElementById("ed-img-rotate") as HTMLInputElement | null;
    rotateEl?.addEventListener("change", () => {
      pushUndo();
      ensureImgSlot().rotate = clampNumber(Number(rotateEl.value), -180, 180);
      markDirty();
      render();
    });

    document.querySelectorAll<HTMLElement>("[data-ed-rotate]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const deg = Number(btn.dataset.edRotate);
        if (!Number.isFinite(deg)) return;
        pushUndo();
        if (deg === 0) {
          ensureImgSlot().rotate = 0;
        } else {
          const cur = ensureImgSlot().rotate ?? 0;
          let next = cur + deg;
          if (next > 180) next -= 360;
          if (next < -180) next += 360;
          ensureImgSlot().rotate = clampNumber(next, -180, 180);
        }
        markDirty();
        render();
      });
    });

    // Direct drag-to-pan inside the selected photo frame
    const selectedPhotoBox = document.querySelector<HTMLElement>(
      `#editor-phone-frame .ed-photo-box.is-selected[data-editor-slot="${imgKey}"]`,
    );
    const selectedImgEl = selectedPhotoBox?.querySelector<HTMLImageElement>("img");
    if (selectedPhotoBox && selectedImgEl) {
      let dragging = false;
      let moved = false;
      let startX = 0;
      let startY = 0;
      let startPosX = draft.visualOverrides.imageSlots[imgKey]?.posX ?? 50;
      let startPosY = draft.visualOverrides.imageSlots[imgKey]?.posY ?? 50;
      let curPosX = startPosX;
      let curPosY = startPosY;

      selectedPhotoBox.addEventListener("pointerdown", (ev) => {
        if (ev.button !== 0) return;
        dragging = true;
        moved = false;
        startX = ev.clientX;
        startY = ev.clientY;
        startPosX = draft.visualOverrides.imageSlots[imgKey]?.posX ?? 50;
        startPosY = draft.visualOverrides.imageSlots[imgKey]?.posY ?? 50;
        curPosX = startPosX;
        curPosY = startPosY;
        selectedPhotoBox.classList.add("is-dragging");
        try {
          selectedPhotoBox.setPointerCapture(ev.pointerId);
        } catch {}
      });

      selectedPhotoBox.addEventListener("pointermove", (ev) => {
        if (!dragging) return;
        const rect = selectedPhotoBox.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;
        if (Math.abs(dx) > 3 || Math.abs(dy) > 3) moved = true;
        const rot = draft.visualOverrides.imageSlots[imgKey]?.rotate ?? 0;
        const { dxLocal, dyLocal } = mapRotatedDragDelta(dx, dy, rot);
        curPosX = Math.round(clampNumber(startPosX - (dxLocal / rect.width) * 100, 0, 100));
        curPosY = Math.round(clampNumber(startPosY - (dyLocal / rect.height) * 100, 0, 100));
        selectedImgEl.style.objectPosition = `${curPosX}% ${curPosY}%`;
      });

      const finishDrag = (ev: PointerEvent) => {
        if (!dragging) return;
        dragging = false;
        selectedPhotoBox.classList.remove("is-dragging");
        try {
          selectedPhotoBox.releasePointerCapture(ev.pointerId);
        } catch {}
        if (moved && (curPosX !== startPosX || curPosY !== startPosY)) {
          pushUndo();
          const slot = ensureImgSlot();
          slot.posX = curPosX;
          slot.posY = curPosY;
          markDirty();
          render();
        }
      };

      selectedPhotoBox.addEventListener("pointerup", finishDrag);
      selectedPhotoBox.addEventListener("pointercancel", finishDrag);
    }

    document.getElementById("btn-editor-clear-img")?.addEventListener("click", () => {
      pushUndo();
      draft.visualOverrides.imageSlots[imgKey] = { mode: "cleared" };
      markDirty();
      render();
    });

    const uploadOrPasteImageFile = async (rawFile: File) => {
      if (state.editorUploadingFile) return;
      const altEl = document.getElementById("ed-upload-alt") as HTMLInputElement | null;
      const altInput = altEl?.value.trim() || `Ảnh ${imgKey}`;
      const reqSessionGen = sessionStore.getGeneration();
      const targetWid = wid;
      const opGen = ++editorUploadOpGen;

      clearEditorUploadPreview();
      state.editorUploadPreviewUrl = URL.createObjectURL(rawFile);
      state.editorUploadingFile = true;
      render();

      try {
        const prepared = await prepareImageFileForUpload(rawFile);
        if (
          opGen !== editorUploadOpGen ||
          reqSessionGen !== sessionStore.getGeneration() ||
          state.selectedWeddingId !== targetWid ||
          !state.editDraft
        ) {
          return;
        }
        const res = await adminApi.uploadMediaFile(targetWid, prepared.file, altInput, {
          expectedSessionGen: reqSessionGen,
        });
        if (
          opGen !== editorUploadOpGen ||
          reqSessionGen !== sessionStore.getGeneration() ||
          state.selectedWeddingId !== targetWid ||
          !state.editDraft
        ) {
          return;
        }
        // Fetch the EXACT saved bytes from server for preview (guarantees Admin preview == Guest bytes!)
        pushUndo();
        state.editDraft.visualOverrides.imageSlots[imgKey] = {
          mode: "selected",
          mediaId: res.media.id,
          url: res.media.url,
          alt: res.media.alt,
          posX: 50,
          posY: 50,
          zoom: 1,
          rotate: 0,
        };
        markDirty();
        clearEditorUploadPreview();
        state.editorUploadingFile = false;
        const compressNote = prepared.compressed
          ? ` (đã nén ${Math.ceil(prepared.originalBytes / 1024)} KB → ${Math.ceil(res.byteSize / 1024)} KB)`
          : ` (${Math.ceil(res.byteSize / 1024)} KB)`;
        showToast("ok", `Đã tải ảnh lên${compressNote} và gắn vào khung ${imgKey}!`);
        await openWeddingDetail(targetWid, "editor", { preserveDirtyDraft: true });
      } catch (err) {
        if (opGen !== editorUploadOpGen || reqSessionGen !== sessionStore.getGeneration()) return;
        clearEditorUploadPreview();
        state.editorUploadingFile = false;
        showToast("err", err instanceof Error ? err.message : formatApiErrorVi(err));
        render();
      }
    };

    const uploadInput = document.getElementById("ed-upload-file") as HTMLInputElement | null;
    uploadInput?.addEventListener("change", async () => {
      const file = uploadInput.files?.[0];
      uploadInput.value = "";
      if (!file) return;
      await uploadOrPasteImageFile(file);
    });

    // Clipboard paste support (Ctrl+V) when an image slot is selected
    activeEditorPasteHandler = (ev: ClipboardEvent) => {
      const target = ev.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      const items = ev.clipboardData?.items;
      if (!items) return;
      for (const item of Array.from(items)) {
        if (item.kind === "file" && item.type.startsWith("image/")) {
          const pastedFile = item.getAsFile();
          if (pastedFile) {
            ev.preventDefault();
            void uploadOrPasteImageFile(pastedFile);
            break;
          }
        }
      }
    };
    document.addEventListener("paste", activeEditorPasteHandler);

    document.getElementById("editor-add-media-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (state.editorAddingMedia) return;
      const urlInput = (document.getElementById("ed-new-media-url") as HTMLInputElement).value.trim();
      const altInput =
        (document.getElementById("ed-new-media-alt") as HTMLInputElement).value.trim() ||
        `Ảnh ${imgKey}`;
      if (!urlInput.startsWith("https://")) {
        showToast("err", "Chỉ chấp nhận đường dẫn ảnh HTTPS hợp lệ.");
        return;
      }
      const reqSessionGen = sessionStore.getGeneration();
      const targetWid = wid;
      state.editorAddingMedia = true;
      render();
      try {
        const res = await adminApi.addMedia(
          targetWid,
          {
            objectKey: `${imgKey}-${crypto.randomUUID().slice(0, 8)}`,
            url: urlInput,
            alt: altInput,
            sortOrder: (state.detail?.media.length ?? 0) + 1,
            visibility: "public",
          },
          { expectedSessionGen: reqSessionGen },
        );
        if (reqSessionGen !== sessionStore.getGeneration() || state.selectedWeddingId !== targetWid || !state.editDraft) return;
        pushUndo();
        state.editDraft.visualOverrides.imageSlots[imgKey] = {
          mode: "selected",
          mediaId: res.media.id,
          url: res.media.url,
          alt: res.media.alt,
          posX: 50,
          posY: 50,
          zoom: 1,
          rotate: 0,
        };
        markDirty();
        state.editorAddingMedia = false;
        showToast("ok", `Đã thêm ảnh vào kho thiệp và gắn vào khung ${imgKey}!`);
        await openWeddingDetail(targetWid, "editor", { preserveDirtyDraft: true });
      } catch (err) {
        if (reqSessionGen !== sessionStore.getGeneration()) return;
        state.editorAddingMedia = false;
        showToast("err", formatApiErrorVi(err));
        render();
      }
    });
  }
}

render();
