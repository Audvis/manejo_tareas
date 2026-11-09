import type { ErrorLevel } from "@/lib/domain/enums";
import { computeFingerprint } from "../fingerprint";
import {
  buildNormalizedError,
  type Frame,
  type NormalizedError,
  type NormalizeResult,
} from "../normalized";
import { levelRank, parseStack, parseTextLog } from "../stack-parse";
import { logsConsoleUrl } from "./console-url";
import type { LogEvent, LogsBatch } from "./schemas";

// design §8.9 (CWL-4…7): forwarder batch → one occurrence per log event that
// reaches minLevel.

type Obj = Record<string, unknown>;

function obj(v: unknown): Obj | undefined {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    ? (v as Obj)
    : undefined;
}
function str(v: unknown): string | undefined {
  if (typeof v === "string" && v !== "") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return undefined;
}

/** pino numeric levels and the usual level names. */
export function mapLogLevel(value: unknown): ErrorLevel {
  if (typeof value === "number") {
    if (value >= 60) return "fatal";
    if (value >= 50) return "error";
    if (value >= 40) return "warning";
    if (value >= 30) return "info";
    return "debug";
  }
  const v = String(value ?? "").toLowerCase();
  if (
    [
      "fatal",
      "critical",
      "crit",
      "emerg",
      "emergency",
      "alert",
      "panic",
    ].includes(v)
  ) {
    return "fatal";
  }
  if (["error", "err", "severe"].includes(v)) return "error";
  if (["warn", "warning"].includes(v)) return "warning";
  if (["debug", "trace", "verbose", "silly", "fine"].includes(v))
    return "debug";
  return "info";
}

type Parsed = {
  message: string;
  level: ErrorLevel;
  errorType?: string;
  frames: Frame[];
  stackRaw?: string;
  tags: Record<string, string>;
  extra: Obj;
  environment?: string;
};

const TAG_FIELDS = ["requestId", "traceId", "userId"];
const CONSUMED = new Set([
  "level",
  "severity",
  "lvl",
  "message",
  "msg",
  "stack",
  "exception",
  "err",
  "error",
  "name",
  "environment",
  "env",
  ...TAG_FIELDS,
]);

/** JSON-structured line (pino, winston, bunyan…) or null. */
export function parseJsonLog(message: string): Parsed | null {
  const trimmed = message.trim();
  if (!trimmed.startsWith("{")) return null;
  let data: Obj | undefined;
  try {
    data = obj(JSON.parse(trimmed));
  } catch {
    return null;
  }
  if (!data) return null;
  const levelField = data.level ?? data.severity ?? data.lvl;
  const text = str(data.msg) ?? str(data.message);
  if (levelField === undefined || text === undefined) return null;

  const err = obj(data.err) ?? obj(data.error);
  const stackText = str(data.stack) ?? str(err?.stack) ?? str(data.exception);
  const stack = stackText ? parseStack(stackText) : null;
  const tags: Record<string, string> = {};
  for (const field of TAG_FIELDS) {
    const value = str(data[field]);
    if (value) tags[field] = value;
  }
  const environment = str(data.environment) ?? str(data.env);
  if (environment) tags.environment = environment;
  const extra: Obj = {};
  for (const [key, value] of Object.entries(data)) {
    if (!CONSUMED.has(key)) extra[key] = value;
  }
  if (err) {
    const { stack: _stack, ...rest } = err;
    void _stack;
    extra.err = rest;
  }
  return {
    message: text,
    level: mapLogLevel(levelField),
    errorType:
      str(err?.type) ?? str(err?.name) ?? str(data.name) ?? stack?.errorType,
    frames: stack?.frames ?? [],
    stackRaw: stackText,
    tags,
    extra,
    environment,
  };
}

function parseEvent(event: LogEvent): Parsed {
  const json = parseJsonLog(event.message);
  if (json) return json;
  const text = parseTextLog(event.message);
  return { ...text, extra: {} };
}

export function normalizeLogsBatch(
  batch: LogsBatch,
  options: { minLevel: ErrorLevel },
): NormalizeResult {
  const events: NormalizedError[] = [];
  const min = levelRank(options.minLevel);
  for (const event of batch.events) {
    const parsed = parseEvent(event);
    if (levelRank(parsed.level) < min) continue;
    const frames = parsed.frames;
    events.push(
      buildNormalizedError({
        source: "cloudwatch_logs",
        fingerprint: computeFingerprint({
          source: "logs",
          scope: batch.logGroup,
          errorType: parsed.errorType,
          message: parsed.message,
          frames,
        }),
        sourceEventId: event.id,
        message: parsed.message,
        errorType: parsed.errorType,
        level: parsed.level,
        environment: parsed.environment,
        service: batch.logGroup,
        occurredAt: new Date(event.timestamp),
        stackFrames: frames,
        stackRaw: parsed.stackRaw,
        tags: parsed.tags,
        contexts: {
          aws: {
            accountId: batch.owner,
            region: batch.region,
            logGroup: batch.logGroup,
            logStream: batch.logStream,
            subscriptionFilters: batch.subscriptionFilters,
          },
        },
        extra: {
          ...parsed.extra,
          ...(event.groupedIds.length > 1
            ? { groupedLines: event.groupedIds.length }
            : {}),
        },
        sourceUrl: logsConsoleUrl({
          region: batch.region,
          logGroup: batch.logGroup,
          logStream: batch.logStream,
          timestamp: event.timestamp,
        }),
        rawFragment: event,
      }),
    );
  }
  if (events.length === 0) return { kind: "ignored", reason: "no_error_lines" };
  return { kind: "occurrences", events };
}
