// Mirrors the Postgres enums of design §3. Order matters where the SQL enum is
// ascending (org_role, ticket_priority, error_level).

export const ORG_ROLES = ["viewer", "member", "admin", "owner"] as const;
export type OrgRole = (typeof ORG_ROLES)[number];

export const TICKET_TYPES = [
  "bug",
  "task",
  "story",
  "epic",
  "subtask",
] as const;
export type TicketType = (typeof TICKET_TYPES)[number];

export const TICKET_PRIORITIES = [
  "lowest",
  "low",
  "medium",
  "high",
  "highest",
] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export const TICKET_SOURCES = [
  "manual",
  "mcp",
  "sentry",
  "cloudwatch_alarm",
  "cloudwatch_logs",
  "webhook",
] as const;
export type TicketSource = (typeof TICKET_SOURCES)[number];

export const STATUS_CATEGORIES = ["todo", "in_progress", "done"] as const;
export type StatusCategory = (typeof STATUS_CATEGORIES)[number];

/** Absence of a principal means `system`. */
export const PRINCIPAL_KINDS = ["user", "api_token", "integration"] as const;
export type PrincipalKind = (typeof PRINCIPAL_KINDS)[number];

export const INTEGRATION_TYPES = [
  "sentry",
  "cloudwatch_sns",
  "cloudwatch_logs",
  "generic_webhook",
] as const;
export type IntegrationType = (typeof INTEGRATION_TYPES)[number];

export const DELIVERY_STATUSES = [
  "pending",
  "processed",
  "failed",
  "ignored",
] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

export const ERROR_LEVELS = [
  "debug",
  "info",
  "warning",
  "error",
  "fatal",
] as const;
export type ErrorLevel = (typeof ERROR_LEVELS)[number];

export const ENRICHMENT_STATUSES = [
  "not_needed",
  "pending",
  "done",
  "failed",
] as const;
export type EnrichmentStatus = (typeof ENRICHMENT_STATUSES)[number];

export const COMMENT_KINDS = ["user", "system"] as const;
export type CommentKind = (typeof COMMENT_KINDS)[number];

export const WORKFLOW_MODES = ["free", "restricted"] as const;
export type WorkflowMode = (typeof WORKFLOW_MODES)[number];

export const ACTIVITY_KINDS = [
  "ticket_created",
  "field_changed",
  "label_added",
  "label_removed",
  "comment_added",
  "comment_edited",
  "comment_deleted",
  "attachment_added",
  "attachment_removed",
  "ticket_deleted",
  "error_linked",
  "error_regressed",
  "external_signal",
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];
