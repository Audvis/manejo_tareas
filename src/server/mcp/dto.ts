import "server-only";
import { z } from "zod";
import {
  ERROR_LEVELS,
  STATUS_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_SOURCES,
  TICKET_TYPES,
  type StatusCategory,
  type TicketPriority,
  type TicketSource,
  type TicketType,
} from "@/lib/domain/enums";
import { toAppError } from "@/server/db/errors";
import { env } from "@/server/env";
import type { ToolCtx } from "./errors";

// design §7.3: the DTOs MCP tools return. The zod schemas double as the
// tools' outputSchema, so structuredContent is validated by the SDK.

export const principalRefSchema = z.object({
  id: z.string(),
  kind: z.string(),
  displayName: z.string(),
});

export const ticketSummarySchema = z.object({
  id: z.string(),
  key: z.string(),
  projectKey: z.string(),
  type: z.enum(TICKET_TYPES),
  title: z.string(),
  status: z.string(),
  statusCategory: z.enum(STATUS_CATEGORIES),
  priority: z.enum(TICKET_PRIORITIES),
  assignee: z
    .object({
      id: z.string(),
      displayName: z.string(),
      email: z.string().nullable(),
    })
    .nullable(),
  reporter: principalRefSchema.nullable(),
  labels: z.array(z.string()),
  parentKey: z.string().nullable(),
  dueDate: z.string().nullable(),
  source: z.enum(TICKET_SOURCES),
  errorCount: z.number().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
  url: z.string(),
});
export type TicketSummary = z.infer<typeof ticketSummarySchema>;

const record = z.record(z.string(), z.unknown());

export const errorEventSchema = z.object({
  id: z.string(),
  occurredAt: z.string().nullable(),
  message: z.string().nullable(),
  errorType: z.string().nullable(),
  level: z.enum(ERROR_LEVELS).nullable(),
  environment: z.string().nullable(),
  release: z.string().nullable(),
  stackFrames: z.array(z.unknown()),
  stackRaw: z.string().nullable(),
  breadcrumbs: z.array(z.unknown()),
  tags: record,
  contexts: record,
  request: record.nullable(),
  user: record.nullable(),
  extra: record,
  sourceUrl: z.string().nullable(),
  raw: z.unknown().optional(),
  rawTruncated: z.boolean().optional(),
  enriched: z.unknown().optional(),
});
export type ErrorEventDTO = z.infer<typeof errorEventSchema>;

export const errorGroupSchema = z.object({
  groupId: z.string(),
  source: z.enum(TICKET_SOURCES),
  fingerprint: z.string(),
  title: z.string(),
  level: z.enum(ERROR_LEVELS),
  environment: z.string().nullable(),
  release: z.string().nullable(),
  service: z.string().nullable(),
  firstSeen: z.string(),
  lastSeen: z.string(),
  occurrenceCount: z.number(),
  sourceUrl: z.string().nullable(),
  latestEvent: errorEventSchema.nullable(),
});
export type ErrorGroupDTO = z.infer<typeof errorGroupSchema>;

// ---------------------------------------------------------------- tickets

/**
 * Identities are embedded from the org-filtered ticket row (§2.3), so the
 * reporter and assignee always belong to someone linked to this org.
 */
export const SUMMARY_COLUMNS =
  "id, key, type, title, status_key, status_category, priority, due_date, source, labels, error_count, created_at, updated_at, parent_id, project_id, reporter:principals!tickets_reporter_id_fkey(id, kind, display_name), assignee:profiles!tickets_assignee_id_fkey(id, display_name, email)";

export type SummaryRow = {
  id: string;
  key: string;
  type: TicketType;
  title: string;
  status_key: string;
  status_category: StatusCategory;
  priority: TicketPriority;
  due_date: string | null;
  source: TicketSource;
  labels: unknown;
  error_count: number | null;
  created_at: string;
  updated_at: string;
  parent_id: string | null;
  project_id: string;
  reporter: { id: string; kind: string; display_name: string } | null;
  assignee: { id: string; display_name: string; email: string | null } | null;
};

const orgInfo = new WeakMap<ToolCtx, Promise<{ base: string }>>();

/** `${APP_URL}/${org.default_locale}/${slug}`, loaded once per tool call. */
function orgBaseUrl(ctx: ToolCtx): Promise<{ base: string }> {
  let cached = orgInfo.get(ctx);
  if (!cached) {
    cached = (async () => {
      const { data, error } = await ctx.db
        .from("organizations")
        .select("slug, default_locale")
        .single();
      if (error) throw toAppError(error);
      const appUrl = env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "");
      return { base: `${appUrl}/${data.default_locale}/${data.slug}` };
    })();
    orgInfo.set(ctx, cached);
  }
  return cached;
}

function labelNames(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((l) =>
      typeof l === "object" && l !== null && "name" in l
        ? String((l as { name: unknown }).name)
        : null,
    )
    .filter((n): n is string => n !== null);
}

/** Maps ticket_cards rows to TicketSummary, keeping the input order. */
export async function toSummaries(
  ctx: ToolCtx,
  rows: SummaryRow[],
): Promise<TicketSummary[]> {
  if (rows.length === 0) return [];
  const { base } = await orgBaseUrl(ctx);
  const parentIds = [
    ...new Set(rows.map((r) => r.parent_id).filter((id) => id !== null)),
  ];
  const parentKeys = new Map<string, string>();
  if (parentIds.length > 0) {
    const { data, error } = await ctx.db
      .from("ticket_cards")
      .select("id, key")
      .in("id", parentIds);
    if (error) throw toAppError(error);
    for (const p of data ?? []) parentKeys.set(p.id!, p.key!);
  }
  return rows.map((r) => ({
    id: r.id,
    key: r.key,
    projectKey: r.key.slice(0, r.key.lastIndexOf("-")),
    type: r.type,
    title: r.title,
    status: r.status_key,
    statusCategory: r.status_category,
    priority: r.priority,
    assignee: r.assignee
      ? {
          id: r.assignee.id,
          displayName: r.assignee.display_name,
          email: r.assignee.email,
        }
      : null,
    reporter: r.reporter
      ? {
          id: r.reporter.id,
          kind: r.reporter.kind,
          displayName: r.reporter.display_name,
        }
      : null,
    labels: labelNames(r.labels),
    parentKey: r.parent_id ? (parentKeys.get(r.parent_id) ?? null) : null,
    dueDate: r.due_date,
    source: r.source,
    errorCount: r.error_count,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    url: `${base}/browse/${r.key}`,
  }));
}

export async function getSummary(
  ctx: ToolCtx,
  ticketId: string,
): Promise<TicketSummary> {
  const { data, error } = await ctx.db
    .from("ticket_cards")
    .select(SUMMARY_COLUMNS)
    .eq("id", ticketId)
    .single();
  if (error) throw toAppError(error);
  const [summary] = await toSummaries(ctx, [data as unknown as SummaryRow]);
  return summary!;
}

// ---------------------------------------------------------------- errors

/** includeRaw payloads above this serialized size are truncated (§7.3). */
export const RAW_CAP_BYTES = 256 * 1024;

export const EVENT_DTO_COLUMNS =
  "id, group_id, delivery_id, occurred_at, message, error_type, level, environment, release, stack_frames, stack_raw, breadcrumbs, tags, contexts, request, user_context, extra, source_url";
const EVENT_RAW_COLUMNS = `${EVENT_DTO_COLUMNS}, raw_fragment, enriched_raw`;

export function eventColumns(includeRaw: boolean): string {
  return includeRaw ? EVENT_RAW_COLUMNS : EVENT_DTO_COLUMNS;
}

export type EventRow = {
  id: string;
  group_id: string;
  delivery_id: string | null;
  occurred_at: string | null;
  message: string | null;
  error_type: string | null;
  level: (typeof ERROR_LEVELS)[number] | null;
  environment: string | null;
  release: string | null;
  stack_frames: unknown;
  stack_raw: string | null;
  breadcrumbs: unknown;
  tags: unknown;
  contexts: unknown;
  request: unknown;
  user_context: unknown;
  extra: unknown;
  source_url: string | null;
  raw_fragment?: unknown;
  enriched_raw?: unknown;
};

export const GROUP_COLUMNS =
  "id, source, fingerprint, title, level, environment, release, service, first_seen, last_seen, occurrence_count, source_url, last_event_id, ticket_id";

export type GroupRow = {
  id: string;
  source: TicketSource;
  fingerprint: string;
  title: string;
  level: (typeof ERROR_LEVELS)[number];
  environment: string | null;
  release: string | null;
  service: string | null;
  first_seen: string;
  last_seen: string;
  occurrence_count: number;
  source_url: string | null;
  last_event_id: string | null;
  ticket_id: string | null;
};

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const asObj = (v: unknown): Obj => (isObj(v) ? v : {});
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Header names always masked, whatever the source sent (ING-11). */
const SENSITIVE_HEADER =
  /authorization|cookie|token|secret|signature|api[-_]?key|password/i;

function maskedRequest(value: unknown): Obj | null {
  if (!isObj(value)) return null;
  const headers = value.headers;
  if (isObj(headers)) {
    return {
      ...value,
      headers: Object.fromEntries(
        Object.entries(headers).map(([k, v]) => [
          k,
          SENSITIVE_HEADER.test(k) ? "[Filtered]" : v,
        ]),
      ),
    };
  }
  if (Array.isArray(headers)) {
    return {
      ...value,
      headers: headers.map((pair) =>
        Array.isArray(pair) && SENSITIVE_HEADER.test(String(pair[0]))
          ? [pair[0], "[Filtered]"]
          : pair,
      ),
    };
  }
  return value;
}

function capped(value: unknown): { raw: unknown; rawTruncated: boolean } {
  const text = JSON.stringify(value ?? null);
  if (Buffer.byteLength(text, "utf8") <= RAW_CAP_BYTES) {
    return { raw: value ?? null, rawTruncated: false };
  }
  return {
    raw: Buffer.from(text, "utf8").subarray(0, RAW_CAP_BYTES).toString("utf8"),
    rawTruncated: true,
  };
}

/** raw = raw_fragment ?? delivery.raw_body (?? raw_text), like the UI viewer. */
async function loadRaw(ctx: ToolCtx, row: EventRow): Promise<unknown> {
  if (row.raw_fragment !== null && row.raw_fragment !== undefined) {
    return row.raw_fragment;
  }
  if (!row.delivery_id) return null;
  const { data, error } = await ctx.db
    .from("integration_deliveries")
    .select("raw_body, raw_text")
    .eq("id", row.delivery_id)
    .maybeSingle();
  if (error) throw toAppError(error);
  return data?.raw_body ?? data?.raw_text ?? null;
}

export async function toEventDTO(
  ctx: ToolCtx,
  row: EventRow,
  includeRaw: boolean,
): Promise<ErrorEventDTO> {
  const dto: ErrorEventDTO = {
    id: row.id,
    occurredAt: row.occurred_at,
    message: row.message,
    errorType: row.error_type,
    level: row.level,
    environment: row.environment,
    release: row.release,
    stackFrames: asList(row.stack_frames),
    stackRaw: row.stack_raw,
    breadcrumbs: asList(row.breadcrumbs),
    tags: asObj(row.tags),
    contexts: asObj(row.contexts),
    request: maskedRequest(row.request),
    user: isObj(row.user_context) ? row.user_context : null,
    extra: asObj(row.extra),
    sourceUrl: row.source_url,
  };
  if (!includeRaw) return dto;
  const raw = capped(await loadRaw(ctx, row));
  dto.raw = raw.raw;
  if (raw.rawTruncated) dto.rawTruncated = true;
  if (row.enriched_raw !== null && row.enriched_raw !== undefined) {
    const enriched = capped(row.enriched_raw);
    dto.enriched = enriched.raw;
    if (enriched.rawTruncated) dto.rawTruncated = true;
  }
  return dto;
}

export function toGroupDTO(
  row: GroupRow,
  latestEvent: ErrorEventDTO | null,
): ErrorGroupDTO {
  return {
    groupId: row.id,
    source: row.source,
    fingerprint: row.fingerprint,
    title: row.title,
    level: row.level,
    environment: row.environment,
    release: row.release,
    service: row.service,
    firstSeen: row.first_seen,
    lastSeen: row.last_seen,
    occurrenceCount: Number(row.occurrence_count),
    sourceUrl: row.source_url,
    latestEvent,
  };
}

/** The group's latest event: last_event_id, else the most recent snapshot. */
export async function latestEventRow(
  ctx: ToolCtx,
  group: GroupRow,
  includeRaw: boolean,
): Promise<EventRow | null> {
  let query = ctx.db
    .from("error_events")
    .select(eventColumns(includeRaw))
    .eq("group_id", group.id);
  query = group.last_event_id
    ? query.eq("id", group.last_event_id)
    : query.order("created_at", { ascending: false });
  const { data, error } = await query.limit(1).maybeSingle();
  if (error) throw toAppError(error);
  return (data as unknown as EventRow | null) ?? null;
}
