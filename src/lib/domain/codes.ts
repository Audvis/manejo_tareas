// Closed code lists (design §6.3 "Key completeness"). Every value must have a
// message key in both messages/es.json and messages/en.json.

export { ACTIVITY_KINDS, type ActivityKind } from "./enums";

/** `errors.<code>`: DB codes mapped by toAppError (§11) plus app-level codes. */
export const APP_ERROR_CODES = [
  // P0001 codes raised by SQL functions and triggers
  "last_owner",
  "invalid_parent",
  "epic_cannot_have_parent",
  "epic_has_children",
  "subtask_requires_parent",
  "invalid_subtask_parent",
  "subtask_type_change",
  "has_subtasks",
  "immutable_field",
  "assignee_not_member",
  "status_not_in_project",
  "transition_not_allowed",
  "invalid_status_name",
  "status_name_taken",
  "status_limit_reached",
  "status_is_initial",
  "invalid_target_status",
  "invalid_status_order",
  "invitation_invalid",
  "invitation_expired",
  "invitation_email_mismatch",
  "email_not_confirmed",
  "invalid_rank",
  "actor_required",
  "project_not_found",
  "project_archived",
  "org_creation_disabled",
  "not_found",
  "not_a_member",
  "invalid_target",
  "invalid_patch",
  "forbidden",
  // constraint and app-level codes
  "project_key_taken",
  "slug_taken",
  "slug_reserved",
  "label_exists",
  "invitation_exists",
  "conflict",
  "validation_failed",
  "invalid_reference",
  "internal_error",
  "file_too_large",
  "file_type_blocked",
  "upload_failed",
  // Supabase Auth failures; messageKey is auth.errors.<code> (§6.1)
  "auth_failed",
] as const;
export type AppErrorCode = (typeof APP_ERROR_CODES)[number];

/** `auth.errors.<code>` (§6.1). Unknown Supabase codes map to `unknown`. */
export const AUTH_ERROR_CODES = [
  "invalid_credentials",
  "email_not_confirmed",
  "user_already_exists",
  "email_exists",
  "weak_password",
  "same_password",
  "email_address_invalid",
  "over_email_send_rate_limit",
  "over_request_rate_limit",
  "otp_expired",
  "signup_disabled",
  "session_expired",
  "unknown",
] as const;
export type AuthErrorCode = (typeof AUTH_ERROR_CODES)[number];

/**
 * `integrations.reason.<code>` (§4.7). Stored as `<code>` or `<code>:<arg>`
 * (for example `resource:installation`).
 */
export const DELIVERY_REASON_CODES = [
  "resource",
  "environment",
  "insufficient_data",
  "no_error_lines",
  "no_linked_ticket",
  "subscription_confirmed",
  "unsubscribe_confirmation",
  "project_archived",
  "below_min_level",
] as const;
export type DeliveryReasonCode = (typeof DELIVERY_REASON_CODES)[number];

/** `integrations.error.<code>` (§4.7). Stored as `<code>:<detail>`. */
export const DELIVERY_ERROR_CODES = [
  "invalid_json",
  "schema_invalid",
  "normalize_failed",
  "time_budget_exceeded",
  "dedup_conflict",
  "subscribe_failed",
  "subscribe_url_invalid",
  "project_archived",
  "internal_error",
] as const;
export type DeliveryErrorCode = (typeof DELIVERY_ERROR_CODES)[number];

/**
 * `errorsPanel.enrichment.<code>` (§4.7). `http` is stored as
 * `http_<status>`; the status is passed to the message as an argument.
 */
export const ENRICHMENT_ERROR_CODES = [
  "http",
  "timeout",
  "invalid_json",
  "too_large",
  "network",
  "url_not_allowed",
] as const;
export type EnrichmentErrorCode = (typeof ENRICHMENT_ERROR_CODES)[number];

/** `comments.system.<kind>` (§4.4 `comments.system_kind`). */
export const SYSTEM_COMMENT_KINDS = [
  "error_occurrences",
  "error_regressed",
  "external_resolved",
  "external_unresolved",
  "external_assigned",
  "external_ignored",
  "alarm_ok",
] as const;
export type SystemCommentKind = (typeof SYSTEM_COMMENT_KINDS)[number];

/** Keys produced by issueToMessage (§6.3) and domain refinements. */
export const VALIDATION_KEYS = [
  "validation.required",
  "validation.invalid_type",
  "validation.invalid_value",
  "validation.too_small.string",
  "validation.too_small.number",
  "validation.too_small.array",
  "validation.too_big.string",
  "validation.too_big.number",
  "validation.too_big.array",
  "validation.invalid_format.email",
  "validation.invalid_format.url",
  "validation.invalid_format.uuid",
  "validation.invalid_format.regex",
  "validation.invalid_format.date",
  "validation.invalid_format.other",
  "validation.custom",
  "validation.parent_not_epic",
  "validation.subtask_parent_required",
  "validation.slug_reserved",
  "validation.passwords_mismatch",
  "validation.slug_confirm_mismatch",
] as const;
export type ValidationKey = (typeof VALIDATION_KEYS)[number];
