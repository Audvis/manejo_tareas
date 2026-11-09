import { z } from "zod";
import { ERROR_LEVELS, TICKET_SOURCES } from "@/lib/domain/enums";

// design §8.3: the normalized occurrence every adapter produces. The same
// schema validates adapter output before it reaches apply_error_occurrence,
// whose p_event keys are exactly these camelCase names. Frames and
// breadcrumbs keep the snake_case shape stored in error_events (§4.7).

export const MAX_FRAMES = 200;
export const MAX_BREADCRUMBS = 100;
export const MAX_TAGS = 100;
export const MAX_MESSAGE = 10_000;
export const MAX_STACK_RAW = 50_000;
export const MAX_TITLE = 255;

const optStr = z.string().nullable().optional();

export const FrameSchema = z.object({
  filename: optStr,
  abs_path: optStr,
  module: optStr,
  function: optStr,
  lineno: z.number().nullable().optional(),
  colno: z.number().nullable().optional(),
  in_app: z.boolean().optional(),
  context_line: optStr,
  pre_context: z.array(z.string()).optional(),
  post_context: z.array(z.string()).optional(),
});
export type Frame = z.infer<typeof FrameSchema>;

export const BreadcrumbSchema = z.object({
  timestamp: z.union([z.string(), z.number()]).nullable().optional(),
  category: optStr,
  type: optStr,
  level: optStr,
  message: optStr,
  data: z.record(z.string(), z.unknown()).nullable().optional(),
});
export type Breadcrumb = z.infer<typeof BreadcrumbSchema>;

export const RequestInfoSchema = z.object({
  method: optStr,
  url: optStr,
  query: z.unknown().optional(),
  headers: z.record(z.string(), z.string()).optional(),
  data: z.unknown().optional(),
});
export type RequestInfo = z.infer<typeof RequestInfoSchema>;

export const UserContextSchema = z.object({
  id: optStr,
  email: optStr,
  username: optStr,
  ip_address: optStr,
});
export type UserContext = z.infer<typeof UserContextSchema>;

export const NormalizedErrorSchema = z.object({
  source: z.enum(TICKET_SOURCES),
  fingerprint: z.string().min(1).max(300),
  externalId: z.string().optional(),
  sourceEventId: z.string().optional(),
  title: z.string().min(1).max(MAX_TITLE),
  message: z.string().max(MAX_MESSAGE),
  errorType: z.string().optional(),
  level: z.enum(ERROR_LEVELS),
  environment: z.string().max(64).optional(),
  release: z.string().max(200).optional(),
  service: z.string().max(200).optional(),
  platform: z.string().optional(),
  serverName: z.string().optional(),
  occurredAt: z.date(),
  stackFrames: z.array(FrameSchema).max(MAX_FRAMES),
  stackRaw: z.string().max(MAX_STACK_RAW).optional(),
  breadcrumbs: z.array(BreadcrumbSchema).max(MAX_BREADCRUMBS),
  tags: z
    .record(z.string(), z.string())
    .refine((t) => Object.keys(t).length <= MAX_TAGS),
  contexts: z.record(z.string(), z.unknown()),
  request: RequestInfoSchema.optional(),
  user: UserContextSchema.optional(),
  extra: z.record(z.string(), z.unknown()),
  sourceUrl: z
    .string()
    .refine((u) => u.startsWith("https://"))
    .optional(),
  rawFragment: z.unknown().optional(),
  /** Set by the Sentry adapter when the full event is fetched later (§8.7). */
  enrichmentStatus: z.literal("pending").optional(),
});
export type NormalizedError = z.infer<typeof NormalizedErrorSchema>;

export type SignalKind =
  "resolved" | "unresolved" | "assigned" | "ignored" | "alarm_ok";

/** What `adapter.normalize` returns (§8.3 step 2). */
export type NormalizeResult =
  | { kind: "occurrences"; events: NormalizedError[] }
  | {
      kind: "signal";
      signal: SignalKind;
      fingerprint: string;
      details: Record<string, unknown>;
    }
  | { kind: "subscription"; subscribeUrl: string; topicArn: string }
  | { kind: "ignored"; reason: string };

export function truncate(value: string, max: number): string {
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1)}…`;
}

export function firstLine(value: string): string {
  const line = value.split(/\r?\n/).find((l) => l.trim() !== "");
  return (line ?? value).trim();
}

/** `errorType: firstLine(message)`, or the first line alone (§8.3). */
export function deriveTitle(
  errorType: string | undefined,
  message: string,
): string {
  const line = firstLine(message);
  const base = errorType
    ? line
      ? `${errorType}: ${line}`
      : errorType
    : line || "Error";
  return truncate(base, MAX_TITLE);
}

function clampString(
  value: string | null | undefined,
  max: number,
): string | undefined {
  if (value === null || value === undefined) return undefined;
  const trimmed = value.trim();
  if (trimmed === "") return undefined;
  return truncate(trimmed, max);
}

/** Only https links are kept as source links (SEC-6, §8.3). */
export function httpsOrUndefined(url: unknown): string | undefined {
  if (typeof url !== "string") return undefined;
  try {
    return new URL(url).protocol === "https:" ? url : undefined;
  } catch {
    return undefined;
  }
}

export type NormalizedInput = Omit<
  NormalizedError,
  "title" | "stackFrames" | "breadcrumbs" | "tags" | "contexts" | "extra"
> & {
  title?: string;
  stackFrames?: Frame[];
  breadcrumbs?: Breadcrumb[];
  tags?: Record<string, string>;
  contexts?: Record<string, unknown>;
  extra?: Record<string, unknown>;
};

/**
 * Applies every size limit of §8.3 (frames, breadcrumbs keep the most recent,
 * tags, message, stack, optional strings) and validates the result.
 */
export function buildNormalizedError(input: NormalizedInput): NormalizedError {
  const message = truncate(input.message ?? "", MAX_MESSAGE);
  const errorType = clampString(input.errorType, 200);
  const tags = Object.fromEntries(
    Object.entries(input.tags ?? {}).slice(0, MAX_TAGS),
  );
  const occurredAt = Number.isNaN(input.occurredAt.getTime())
    ? new Date()
    : input.occurredAt;
  return NormalizedErrorSchema.parse({
    ...input,
    errorType,
    message,
    title: truncate(
      clampString(input.title, MAX_TITLE) ?? deriveTitle(errorType, message),
      MAX_TITLE,
    ),
    environment: clampString(input.environment, 64),
    release: clampString(input.release, 200),
    service: clampString(input.service, 200),
    platform: clampString(input.platform, 100),
    serverName: clampString(input.serverName, 200),
    occurredAt,
    stackFrames: (input.stackFrames ?? []).slice(0, MAX_FRAMES),
    stackRaw:
      input.stackRaw === undefined
        ? undefined
        : truncate(input.stackRaw, MAX_STACK_RAW),
    breadcrumbs: (input.breadcrumbs ?? []).slice(-MAX_BREADCRUMBS),
    tags,
    contexts: input.contexts ?? {},
    extra: input.extra ?? {},
    sourceUrl: httpsOrUndefined(input.sourceUrl),
  });
}
