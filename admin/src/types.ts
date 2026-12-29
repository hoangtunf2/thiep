export type StudioRole = "studio_admin" | "studio_editor" | "couple_viewer";

export type WeddingLifecycleState =
  | "draft"
  | "active"
  | "expiring_soon"
  | "expired_pending_cleanup"
  | "purged"
  | "archived";

export interface AdminUser {
  id: string;
  email: string;
  displayName: string;
  role: StudioRole;
}

export interface WeddingListItem {
  id: string;
  studioId: string;
  slug: string;
  title: string;
  brideName: string;
  groomName: string;
  status: "draft" | "published" | "archived";
  timezone: string;
  templateId: string;
  templateVersion: string;
  publishedRevisionId: string | null;
  memberRole: "owner" | "editor" | "viewer";
  firstPublishedAt: string | null;
  expiresAt: string | null;
  expiryVersion: number;
  purgedAt: string | null;
  fullPurgedAt?: string | null;
  remainingSeconds: number | null;
  lifecycleState: WeddingLifecycleState;
  createdAt: string;
  updatedAt: string;
}

export interface WeddingEventItem {
  id: string;
  wedding_id: string;
  slug: string;
  side: "groom" | "bride" | "both";
  title: string;
  local_datetime: string;
  timezone: string;
  venue: string;
  address: string;
  maps_url: string | null;
  lunar_date_display: string | null;
  sort_order: number;
}

export interface MediaAssetItem {
  id: string;
  wedding_id: string;
  object_key: string;
  url: string;
  width: number | null;
  height: number | null;
  alt: string;
  sort_order: number;
  visibility: "public" | "private";
}

export interface RevisionSummary {
  id: string;
  revision_number: number;
  template_id: string;
  template_version: string;
  published_at: string;
}

export interface WeddingDetailResponse {
  wedding: WeddingListItem & {
    theme: Record<string, unknown>;
    draftContent: {
      brideParents?: string;
      groomParents?: string;
      story?: string;
      publicGuestbook?: boolean;
    };
    retentionDays: number;
  };
  events: WeddingEventItem[];
  media: MediaAssetItem[];
  revisions: RevisionSummary[];
}

export interface GuestListItem {
  id: string;
  displayName: string;
  salutation: string;
  partySizeLimit: number;
  contactPhone: string | null;
  facebookUrl: string | null;
  notes: string | null;
  activeInviteId: string | null;
  lastOpenedAt: string | null;
  createdAt: string;
}

export interface GuestsResponse {
  page: number;
  limit: number;
  total: number;
  guests: GuestListItem[];
}

export interface RsvpSummaryByEvent {
  eventId: string;
  attendingCount: number;
  declinedCount: number;
  maybeCount: number;
  attendingPartySize: number;
}

export interface RsvpItem {
  id: string;
  guestId: string;
  inviteId: string | null;
  eventId: string;
  eventTitle: string;
  guestDisplayName: string;
  guestSalutation: string;
  status: "attending" | "declined" | "maybe";
  partySize: number;
  note: string | null;
  updatedAt: string;
}

export interface RsvpsResponse {
  page: number;
  limit: number;
  total: number;
  summaryByEvent: RsvpSummaryByEvent[];
  rsvps: RsvpItem[];
}

export interface WishItem {
  id: string;
  guestId: string;
  inviteId: string | null;
  guestDisplayName: string;
  guestSalutation: string;
  message: string;
  moderationStatus: "private" | "pending" | "approved" | "rejected";
  createdAt: string;
}

export interface WishesResponse {
  page: number;
  limit: number;
  total: number;
  wishes: WishItem[];
}

export interface CsvPreviewRowError {
  row: number;
  field: string;
  message: string;
}

export interface CsvDuplicateWarning {
  row: number;
  displayName: string;
  reason: string;
}

export interface CsvPreviewResponse {
  totalRows: number;
  validCount: number;
  errorCount: number;
  duplicateWarningCount: number;
  sampleValidRows: Array<{
    displayName: string;
    salutation: string;
    partySizeLimit: number;
    eventSlugs: string[];
  }>;
  errors: CsvPreviewRowError[];
  duplicateWarnings: CsvDuplicateWarning[];
}

export interface CsvCommitInvite {
  guestId: string;
  displayName: string;
  inviteId: string;
  inviteUrl: string;
  expiresAt: string | null;
}

export interface CsvCommitResponse {
  importId: string;
  idempotentReplay: boolean;
  counts: {
    created: number;
    updated: number;
    skipped: number;
    totalValid: number;
  };
  invites: CsvCommitInvite[];
}

export interface DeliveryPreviewItem {
  inviteId: string;
  displayName: string;
  salutation: string;
  channel: "share_manual";
  inviteUrl: string;
  messageText: string;
  realExternalSend: false;
}

export interface DeliveryPreviewResponse {
  weddingId: string;
  realDeliveryEnabled: boolean;
  previews: DeliveryPreviewItem[];
}

export interface DeliveryJobItem {
  id: string;
  invite_id: string;
  channel: string;
  status: string;
  message_preview: string;
  updated_at: string;
}
