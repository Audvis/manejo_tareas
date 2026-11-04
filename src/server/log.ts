// Structured logger (design §11): one JSON line per event, sensitive keys
// removed, raw bodies never logged. LOG_LEVEL is read directly from
// process.env so logging keeps working when other variables are invalid.

const LEVELS = ["debug", "info", "warn", "error"] as const;
export type LogLevel = (typeof LEVELS)[number];

export type LogFields = {
  requestId?: string;
  orgId?: string;
  integrationId?: string;
  deliveryId?: string;
  tokenPrefix?: string;
  outcome?: string;
  durationMs?: number;
  [key: string]: unknown;
};

const SENSITIVE_KEY = /secret|token|password|authorization|cookie|signature/i;
const ALLOWED_KEYS = new Set(["tokenPrefix"]);

function minLevel(): number {
  const configured = process.env.LOG_LEVEL as LogLevel | undefined;
  const index = configured ? LEVELS.indexOf(configured) : -1;
  return index === -1 ? LEVELS.indexOf("info") : index;
}

/** Deep copy without keys matching SENSITIVE_KEY (except tokenPrefix). */
export function redact(value: unknown, seen = new WeakSet<object>()): unknown {
  if (value instanceof Error) {
    return { name: value.name, message: value.message, stack: value.stack };
  }
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return "[circular]";
  seen.add(value);
  if (Array.isArray(value)) return value.map((item) => redact(item, seen));
  const out: Record<string, unknown> = {};
  for (const [key, inner] of Object.entries(value)) {
    if (SENSITIVE_KEY.test(key) && !ALLOWED_KEYS.has(key)) continue;
    out[key] = redact(inner, seen);
  }
  return out;
}

function write(level: LogLevel, msg: string, fields: LogFields = {}): void {
  if (LEVELS.indexOf(level) < minLevel()) return;
  const line = JSON.stringify({
    level,
    msg,
    time: new Date().toISOString(),
    ...(redact(fields) as Record<string, unknown>),
  });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

export const log = {
  debug: (msg: string, fields?: LogFields) => write("debug", msg, fields),
  info: (msg: string, fields?: LogFields) => write("info", msg, fields),
  warn: (msg: string, fields?: LogFields) => write("warn", msg, fields),
  error: (msg: string, fields?: LogFields) => write("error", msg, fields),
};
