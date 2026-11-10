import type { ErrorLevel } from "@/lib/domain/enums";
import { maskHeaders, maskQuery, maskUrl } from "../mask";
import {
  buildNormalizedError,
  type Breadcrumb,
  type Frame,
  type NormalizedError,
  type NormalizeResult,
  type RequestInfo,
  type UserContext,
} from "../normalized";

// design §8.7 (SEN-3, SEN-4, SEN-7): Sentry webhook → occurrence / signal /
// ignored. Every field is read defensively: unknown shapes are tolerated.

export type SentryNormalizeOptions = {
  sentryBaseUrl: string;
  sentryOrgSlug?: string;
  /** True when the org slug and API token allow fetching the full event. */
  enrichmentEnabled: boolean;
};

type Obj = Record<string, unknown>;

function obj(v: unknown): Obj | undefined {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Obj)
    : undefined;
}
function str(v: unknown): string | undefined {
  if (typeof v === "string") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return undefined;
}
function num(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function strings(v: unknown): string[] | undefined {
  return Array.isArray(v)
    ? v.filter((x): x is string => typeof x === "string")
    : undefined;
}

const LEVELS: ErrorLevel[] = ["fatal", "error", "warning", "info", "debug"];

export function mapSentryLevel(level: unknown): ErrorLevel {
  if (level === "warn") return "warning";
  if (level === "critical") return "fatal";
  return LEVELS.includes(level as ErrorLevel) ? (level as ErrorLevel) : "error";
}

function toDate(v: unknown): Date | undefined {
  if (typeof v === "number") return new Date(v * 1000);
  if (typeof v === "string") {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? undefined : d;
  }
  return undefined;
}

function frame(f: Obj): Frame {
  return {
    filename: str(f.filename) ?? null,
    abs_path: str(f.abs_path) ?? null,
    module: str(f.module) ?? null,
    function: str(f.function) ?? null,
    lineno: num(f.lineno),
    colno: num(f.colno),
    in_app: f.in_app === true,
    context_line: str(f.context_line) ?? null,
    pre_context: strings(f.pre_context) ?? [],
    post_context: strings(f.post_context) ?? [],
  };
}

export function formatFrames(frames: Frame[]): string {
  return frames
    .map((f) => {
      const where = [f.filename ?? f.abs_path ?? "?", f.lineno, f.colno]
        .filter((p) => p !== null && p !== undefined)
        .join(":");
      return `  at ${f.function ?? "?"} (${where})`;
    })
    .join("\n");
}

function tagsOf(v: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (Array.isArray(v)) {
    for (const item of v) {
      if (Array.isArray(item) && item.length >= 2) {
        const k = str(item[0]);
        if (k) out[k] = str(item[1]) ?? "";
      } else {
        const o = obj(item);
        const k = str(o?.key);
        if (k) out[k] = str(o?.value) ?? "";
      }
    }
  } else if (obj(v)) {
    for (const [k, value] of Object.entries(obj(v)!)) {
      out[k] = str(value) ?? JSON.stringify(value) ?? "";
    }
  }
  return out;
}

function breadcrumbsOf(v: unknown): Breadcrumb[] {
  const values = Array.isArray(obj(v)?.values)
    ? (obj(v)!.values as unknown[])
    : Array.isArray(v)
      ? v
      : [];
  return values
    .map(obj)
    .filter((b): b is Obj => b !== undefined)
    .map((b) => ({
      // Sentry sends RFC 3339 strings or epoch seconds; store ISO 8601.
      timestamp: toDate(b.timestamp)?.toISOString() ?? null,
      category: str(b.category) ?? null,
      type: str(b.type) ?? null,
      level: str(b.level) ?? null,
      message: str(b.message) ?? null,
      data: obj(b.data) ?? null,
    }));
}

function requestOf(v: unknown): RequestInfo | undefined {
  const r = obj(v);
  if (!r) return undefined;
  const url = str(r.url);
  return {
    method: str(r.method) ?? null,
    url: url ? maskUrl(url) : null,
    query: maskQuery(r.query_string ?? r.query),
    headers: maskHeaders(r.headers as never),
    data: r.data,
  };
}

function userOf(v: unknown): UserContext | undefined {
  const u = obj(v);
  if (!u) return undefined;
  return {
    id: str(u.id) ?? null,
    email: str(u.email) ?? null,
    username: str(u.username) ?? null,
    ip_address: str(u.ip_address) ?? null,
  };
}

function issueUrl(
  options: SentryNormalizeOptions,
  issueId: string | undefined,
): string | undefined {
  if (!issueId || !options.sentryOrgSlug) return undefined;
  const base = options.sentryBaseUrl.replace(/\/+$/, "");
  return `${base}/organizations/${options.sentryOrgSlug}/issues/${issueId}/`;
}

/** A full Sentry event (alert payload or events/latest response) (SEN-4). */
export function normalizeSentryEvent(
  event: Obj,
  options: SentryNormalizeOptions,
  issue?: Obj,
): NormalizedError {
  const exceptions = Array.isArray(obj(event.exception)?.values)
    ? (obj(event.exception)!.values as unknown[])
    : [];
  const last = obj(exceptions[exceptions.length - 1]);
  const rawFrames = Array.isArray(obj(last?.stacktrace)?.frames)
    ? (obj(last!.stacktrace)!.frames as unknown[])
    : [];
  // Sentry sends frames oldest first; store innermost first.
  const frames = rawFrames
    .map(obj)
    .filter((f): f is Obj => f !== undefined)
    .map(frame)
    .reverse();
  const errorType = str(last?.type);
  const logentry = obj(event.logentry);
  const message =
    str(last?.value) ??
    (str(logentry?.formatted) ||
      str(event.message) ||
      str(event.title) ||
      str(issue?.title) ||
      "");
  const issueId = str(event.issue_id) ?? str(event.groupID) ?? str(issue?.id);
  const contexts = obj(event.contexts) ?? {};
  const extra = { ...(obj(event.extra) ?? {}) };
  for (const key of ["culprit", "transaction", "logger", "dist"]) {
    const value = str(event[key]);
    if (value) extra[key] = value;
  }
  const sdk = obj(event.sdk);
  if (sdk) extra.sdk = sdk;

  return buildNormalizedError({
    source: "sentry",
    fingerprint: `sentry:${issueId ?? str(event.event_id) ?? "unknown"}`,
    externalId: issueId,
    sourceEventId: str(event.event_id) ?? str(event.eventID) ?? str(event.id),
    title: str(event.title),
    message,
    errorType,
    level: mapSentryLevel(event.level),
    environment: str(event.environment),
    release: str(event.release),
    platform: str(event.platform),
    serverName: str(event.server_name),
    occurredAt:
      toDate(event.datetime) ??
      toDate(event.dateCreated) ??
      toDate(event.timestamp) ??
      new Date(),
    stackFrames: frames,
    stackRaw: frames.length
      ? `${errorType ?? "Error"}: ${message}\n${formatFrames(frames)}`
      : undefined,
    breadcrumbs: breadcrumbsOf(event.breadcrumbs),
    tags: tagsOf(event.tags),
    contexts,
    request: requestOf(event.request),
    user: userOf(event.user),
    extra,
    sourceUrl:
      str(event.web_url) ??
      str(issue?.web_url) ??
      str(issue?.permalink) ??
      issueUrl(options, issueId),
  });
}

/** `issue.created` without event details: partial occurrence (§8.7). */
function normalizeIssue(
  issue: Obj,
  options: SentryNormalizeOptions,
): NormalizedError {
  const metadata = obj(issue.metadata) ?? {};
  const id = str(issue.id)!;
  const project = obj(issue.project);
  const extra: Obj = {};
  for (const key of ["shortId", "culprit", "count", "userCount", "status"]) {
    if (issue[key] !== undefined) extra[key] = issue[key];
  }
  if (project) extra.project = project;
  return buildNormalizedError({
    source: "sentry",
    fingerprint: `sentry:${id}`,
    externalId: id,
    title: str(issue.title),
    message: str(metadata.value) ?? str(issue.title) ?? "",
    errorType: str(metadata.type),
    level: mapSentryLevel(issue.level),
    platform: str(issue.platform),
    occurredAt: toDate(issue.lastSeen) ?? toDate(issue.firstSeen) ?? new Date(),
    tags: {},
    contexts: {},
    extra,
    sourceUrl:
      str(issue.web_url) ?? str(issue.permalink) ?? issueUrl(options, id),
    ...(options.enrichmentEnabled ? { enrichmentStatus: "pending" } : {}),
  });
}

const ISSUE_SIGNALS = {
  resolved: "resolved",
  unresolved: "unresolved",
  assigned: "assigned",
  ignored: "ignored",
  archived: "ignored",
} as const;

export function normalizeSentry(
  resource: string | null | undefined,
  body: unknown,
  options: SentryNormalizeOptions,
): NormalizeResult {
  const envelope = obj(body) ?? {};
  const data = obj(envelope.data) ?? {};
  const action = str(envelope.action);

  if (resource === "event_alert" || resource === "error") {
    const event = obj(data.event) ?? obj(data.error);
    if (!event) throw new Error("Sentry payload has no data.event");
    return {
      kind: "occurrences",
      events: [normalizeSentryEvent(event, options)],
    };
  }

  if (resource === "issue") {
    const issue = obj(data.issue);
    const id = str(issue?.id);
    if (!issue || !id) throw new Error("Sentry payload has no data.issue.id");
    if (action === "created") {
      const event = obj(data.event);
      return {
        kind: "occurrences",
        events: [
          event
            ? normalizeSentryEvent(event, options, issue)
            : normalizeIssue(issue, options),
        ],
      };
    }
    const signal =
      action && action in ISSUE_SIGNALS
        ? ISSUE_SIGNALS[action as keyof typeof ISSUE_SIGNALS]
        : undefined;
    if (signal) {
      const actor = obj(envelope.actor);
      const assignee = obj(issue.assignedTo);
      return {
        kind: "signal",
        signal,
        fingerprint: `sentry:${id}`,
        details: {
          source: "Sentry",
          action,
          actor: str(actor?.name) ?? null,
          at: new Date().toISOString(),
          ...(assignee
            ? { assignee: str(assignee.name) ?? str(assignee.email) ?? null }
            : {}),
          ...(obj(issue.statusDetails)
            ? { statusDetails: obj(issue.statusDetails) }
            : {}),
          sourceUrl: str(issue.web_url) ?? str(issue.permalink) ?? null,
        },
      };
    }
    return { kind: "ignored", reason: `resource:issue.${action ?? "unknown"}` };
  }

  return { kind: "ignored", reason: `resource:${resource ?? "unknown"}` };
}
