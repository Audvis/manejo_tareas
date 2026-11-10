import type {
  EnrichmentStatus,
  ErrorLevel,
  IntegrationType,
  TicketSource,
} from "@/lib/domain/enums";

// design §4.7 / §10 VIEW-7: the normalized error_events snapshot as the error
// context panel renders it. jsonb columns are parsed defensively because the
// ingestion normalizers are lenient about provider shapes.

export type StackFrame = {
  filename: string | null;
  absPath: string | null;
  module: string | null;
  function: string | null;
  lineno: number | null;
  colno: number | null;
  inApp: boolean;
  contextLine: string | null;
  preContext: string[];
  postContext: string[];
};

export type Breadcrumb = {
  timestamp: string | null;
  category: string | null;
  type: string | null;
  level: string | null;
  message: string | null;
  data: Record<string, unknown> | null;
};

export type RequestInfoData = {
  method: string | null;
  url: string | null;
  query: Record<string, unknown> | string | null;
  headers: [string, string][];
  data: unknown;
};

export type ErrorEventView = {
  id: string;
  groupId: string;
  title: string | null;
  message: string | null;
  errorType: string | null;
  level: ErrorLevel | null;
  environment: string | null;
  release: string | null;
  service: string | null;
  platform: string | null;
  serverName: string | null;
  occurredAt: string | null;
  createdAt: string;
  occurrences: number;
  stackFrames: StackFrame[];
  stackRaw: string | null;
  breadcrumbs: Breadcrumb[];
  tags: [string, string][];
  contexts: [string, unknown][];
  request: RequestInfoData | null;
  user: [string, string][];
  extra: [string, unknown][];
  sourceUrl: string | null;
  enrichmentStatus: EnrichmentStatus;
  enrichmentError: string | null;
};

export type ErrorEventSummary = {
  id: string;
  occurredAt: string | null;
  createdAt: string;
  occurrences: number;
};

export type ErrorGroupView = {
  id: string;
  source: TicketSource;
  title: string;
  level: ErrorLevel;
  environment: string | null;
  release: string | null;
  service: string | null;
  firstSeen: string;
  lastSeen: string;
  occurrenceCount: number;
  sourceUrl: string | null;
  externalId: string | null;
  lastEventId: string | null;
  integration: { name: string; type: IntegrationType } | null;
  events: ErrorEventSummary[];
};

export const EVENT_COLUMNS =
  "id, group_id, title, message, error_type, level, environment, release, service, platform, server_name, occurred_at, created_at, occurrences, stack_frames, stack_raw, breadcrumbs, tags, contexts, request, user_context, extra, source_url, enrichment_status, enrichment_error";

type Obj = Record<string, unknown>;

function isObj(v: unknown): v is Obj {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
function str(v: unknown): string | null {
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  return null;
}
/** ISO string or epoch seconds (Sentry breadcrumbs) → ISO; anything else → null. */
function isoTimestamp(v: unknown): string | null {
  const date =
    typeof v === "number"
      ? new Date(v * 1000)
      : typeof v === "string"
        ? new Date(v)
        : null;
  return date && !Number.isNaN(date.getTime()) ? date.toISOString() : null;
}

function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.map((x) => str(x) ?? "") : [];
}

/** Header names that are always shown masked, whatever the source sent (ING-11). */
const SENSITIVE_HEADER =
  /authorization|cookie|token|secret|signature|api[-_]?key|password/i;
export const MASKED = "[Filtered]";

function frames(v: unknown): StackFrame[] {
  if (!Array.isArray(v)) return [];
  return v.filter(isObj).map((f) => ({
    filename: str(f.filename),
    absPath: str(f.abs_path),
    module: str(f.module),
    function: str(f.function),
    lineno: num(f.lineno),
    colno: num(f.colno),
    inApp: f.in_app === true,
    contextLine: str(f.context_line),
    preContext: strList(f.pre_context),
    postContext: strList(f.post_context),
  }));
}

function breadcrumbs(v: unknown): Breadcrumb[] {
  if (!Array.isArray(v)) return [];
  return v.filter(isObj).map((b) => ({
    timestamp: isoTimestamp(b.timestamp),
    category: str(b.category),
    type: str(b.type),
    level: str(b.level),
    message: str(b.message),
    data: isObj(b.data) ? b.data : null,
  }));
}

function stringPairs(v: unknown): [string, string][] {
  if (Array.isArray(v)) {
    // Sentry sometimes sends [[key, value], ...]
    return v
      .filter((p): p is unknown[] => Array.isArray(p) && p.length >= 2)
      .map((p) => [str(p[0]) ?? "", str(p[1]) ?? ""]);
  }
  if (!isObj(v)) return [];
  return Object.entries(v)
    .filter(([, value]) => value !== null && value !== undefined)
    .map(([key, value]) => [key, str(value) ?? JSON.stringify(value) ?? ""]);
}

function request(v: unknown): RequestInfoData | null {
  if (!isObj(v)) return null;
  const headers = stringPairs(v.headers).map(
    ([name, value]): [string, string] => [
      name,
      SENSITIVE_HEADER.test(name) ? MASKED : value,
    ],
  );
  const query = isObj(v.query) ? v.query : str(v.query);
  return {
    method: str(v.method),
    url: str(v.url),
    query,
    headers,
    data: v.data ?? null,
  };
}

type EventRow = {
  id: string;
  group_id: string;
  title: string | null;
  message: string | null;
  error_type: string | null;
  level: ErrorLevel | null;
  environment: string | null;
  release: string | null;
  service: string | null;
  platform: string | null;
  server_name: string | null;
  occurred_at: string | null;
  created_at: string;
  occurrences: number;
  stack_frames: unknown;
  stack_raw: string | null;
  breadcrumbs: unknown;
  tags: unknown;
  contexts: unknown;
  request: unknown;
  user_context: unknown;
  extra: unknown;
  source_url: string | null;
  enrichment_status: EnrichmentStatus;
  enrichment_error: string | null;
};

export function toEventView(row: EventRow): ErrorEventView {
  return {
    id: row.id,
    groupId: row.group_id,
    title: row.title,
    message: row.message,
    errorType: row.error_type,
    level: row.level,
    environment: row.environment,
    release: row.release,
    service: row.service,
    platform: row.platform,
    serverName: row.server_name,
    occurredAt: row.occurred_at,
    createdAt: row.created_at,
    occurrences: row.occurrences,
    stackFrames: frames(row.stack_frames),
    stackRaw: row.stack_raw,
    breadcrumbs: breadcrumbs(row.breadcrumbs),
    tags: stringPairs(row.tags),
    contexts: isObj(row.contexts) ? Object.entries(row.contexts) : [],
    request: request(row.request),
    user: stringPairs(row.user_context),
    extra: isObj(row.extra) ? Object.entries(row.extra) : [],
    sourceUrl: row.source_url,
    enrichmentStatus: row.enrichment_status,
    enrichmentError: row.enrichment_error,
  };
}

/** `http_502` → { code: "http", status: "502" } (errorsPanel.enrichment.<code>). */
export function enrichmentErrorCode(
  value: string | null,
): { code: string; status: string } | null {
  if (!value) return null;
  const match = /^http_(\d{3})$/.exec(value);
  if (match) return { code: "http", status: match[1]! };
  return { code: value, status: "" };
}

/** 1 MB display cap for the raw payload viewer (§10). */
export const RAW_DISPLAY_LIMIT = 1024 * 1024;
