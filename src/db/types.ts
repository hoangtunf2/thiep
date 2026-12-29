export interface StudioUserRow {
  id: string;
  identity_provider_id: string;
  email: string;
  display_name: string;
  role: "studio_admin" | "studio_editor" | "couple_viewer";
  password_hash: string | null;
  active: number;
  created_at: string;
}

export interface WeddingRow {
  id: string;
  studio_id: string;
  slug: string;
  title: string;
  bride_name: string;
  groom_name: string;
  status: "draft" | "published" | "archived";
  timezone: string;
  template_id: string;
  template_version: string;
  theme_json: string;
  draft_content_json: string;
  published_revision_id: string | null;
  retention_days: number;
  first_published_at: string | null;
  expires_at: string | null;
  expiry_version: number;
  purged_at: string | null;
  full_purged_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface WeddingMemberRow {
  wedding_id: string;
  user_id: string;
  role: "owner" | "editor" | "viewer";
  created_at: string;
}

export interface WeddingEventRow {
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
  created_at: string;
}

export interface PublicationRevisionRow {
  id: string;
  wedding_id: string;
  revision_number: number;
  template_id: string;
  template_version: string;
  validated_content_json: string;
  published_by: string | null;
  published_at: string;
}

export interface MediaAssetRow {
  id: string;
  wedding_id: string;
  object_key: string;
  url: string;
  width: number | null;
  height: number | null;
  alt: string;
  sort_order: number;
  visibility: "public" | "private";
  created_at: string;
}

export interface GuestRow {
  id: string;
  wedding_id: string;
  display_name: string;
  salutation: string;
  party_size_limit: number;
  contact_phone: string | null;
  facebook_url: string | null;
  notes: string | null;
  active: number;
  created_at: string;
  updated_at: string;
}

export interface InvitationTokenRow {
  id: string;
  wedding_id: string;
  guest_id: string;
  token_hash: string;
  token_ciphertext: string | null;
  token_iv: string | null;
  revoked_at: string | null;
  expires_at: string | null;
  last_opened_at: string | null;
  created_at: string;
}

export interface RsvpRow {
  id: string;
  wedding_id: string;
  guest_id: string;
  invite_id: string | null;
  event_id: string;
  status: "attending" | "declined" | "maybe";
  party_size: number;
  note: string | null;
  last_request_id: string | null;
  updated_at: string;
}

export interface RsvpRequestRow {
  id: string;
  wedding_id: string;
  guest_id: string;
  event_id: string;
  request_id: string;
  payload_hash: string;
  response_json: string;
  created_at: string;
}

export interface WishRow {
  id: string;
  wedding_id: string;
  guest_id: string;
  invite_id: string | null;
  message: string;
  moderation_status: "private" | "pending" | "approved" | "rejected";
  idempotency_key: string;
  payload_hash: string;
  created_at: string;
}

export interface GuestImportRow {
  id: string;
  wedding_id: string;
  status: "in_progress" | "previewed" | "committed" | "failed";
  request_fingerprint: string;
  lease_generation: number;
  counts_json: string;
  errors_json: string;
  result_json: string;
  idempotency_key: string;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface GuestImportItemRow {
  import_id: string;
  wedding_id: string;
  row_number: number;
  guest_id: string;
  invite_id: string;
  action: "created" | "updated";
  created_at: string;
}

export interface DeliveryJobRow {
  id: string;
  wedding_id: string;
  invite_id: string;
  channel: "share_manual" | "mock_v2" | "sms_disabled" | "messenger_disabled";
  message_revision: number;
  message_preview: string;
  idempotency_key: string;
  request_fingerprint: string;
  status:
    | "draft"
    | "shared_manually"
    | "queued"
    | "retry_scheduled"
    | "sent"
    | "failed_permanent"
    | "failed_max_attempts";
  attempts: number;
  max_attempts: number;
  next_retry_at: string | null;
  last_error: string | null;
  provider_receipt_id: string | null;
  created_at: string;
  updated_at: string;
}

export interface AuditEventRow {
  id: string;
  actor_id: string | null;
  wedding_id: string | null;
  event_type: string;
  timestamp: string;
  metadata_minimal: string;
}

export interface PublicInvitationDto {
  apiVersion: "1";
  wedding: {
    title: string;
    template: {
      id: string;
      version: string;
    };
    theme: Record<string, unknown>;
    couple: {
      bride: string;
      groom: string;
      brideParents?: string;
      groomParents?: string;
    };
    story?: string;
    events: Array<{
      id: string;
      side: "groom" | "bride" | "both";
      title: string;
      localDatetime: string;
      timezone: string;
      venue: string;
      address?: string;
      mapsUrl?: string;
      lunarDateDisplay?: string;
    }>;
    images: Array<{
      url: string;
      alt: string;
      width?: number;
      height?: number;
    }>;
  };
  guest: {
    displayName: string;
    salutation: string;
    partySizeLimit: number;
    rsvps: Array<{
      eventId: string;
      status: "attending" | "declined" | "maybe";
      partySize: number;
      updatedAt: string;
    }>;
  };
  capabilities: {
    rsvp: boolean;
    wishes: boolean;
    publicGuestbook: boolean;
  };
}
