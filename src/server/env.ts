import "server-only";

import { z } from "zod";

const KIB = 1024;
const MIB = 1024 * KIB;

// Node's list omits "UTC", which is the documented default (design §16).
const timeZones = new Set<string>([
  "UTC",
  ...Intl.supportedValuesOf("timeZone"),
]);

const bool = (fallback: "true" | "false") =>
  z
    .enum(["true", "false"])
    .default(fallback)
    .transform((v) => v === "true");

const int = (min: number, max: number, fallback: number) =>
  z.coerce.number().int().min(min).max(max).default(fallback);

const bodyBytes = (fallback: number) => int(KIB, 10 * MIB, fallback);

const emptyToUndefined = (v: unknown) => (v === "" ? undefined : v);

const schema = z.object({
  NEXT_PUBLIC_APP_URL: z.url(),
  NEXT_PUBLIC_APP_NAME: z.string().trim().min(1).default("Manejo de Tareas"),
  NEXT_PUBLIC_APP_LOGO_URL: z.preprocess(emptyToUndefined, z.url().optional()),
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(1),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),
  ORG_CREATION_ENABLED: bool("true"),
  NEXT_PUBLIC_ATTACHMENT_MAX_MB: int(1, 50, 25),
  WEBHOOK_MAX_BODY_BYTES_SENTRY: bodyBytes(2 * MIB),
  WEBHOOK_MAX_BODY_BYTES_SNS: bodyBytes(512 * KIB),
  WEBHOOK_MAX_BODY_BYTES_LOGS: bodyBytes(MIB),
  WEBHOOK_MAX_BODY_BYTES_GENERIC: bodyBytes(MIB),
  MCP_MAX_BODY_BYTES: bodyBytes(MIB),
  SENTRY_FETCH_TIMEOUT_MS: int(100, 60_000, 8000),
  // Extra hosts (host or host:port, comma separated) accepted as Sentry base
  // URL besides sentry.io and *.sentry.io, for self-hosted Sentry.
  SENTRY_ALLOWED_HOSTS: z.string().default(""),
  DEFAULT_TIME_ZONE: z
    .string()
    .default("UTC")
    .refine((tz) => timeZones.has(tz), "must be a valid IANA time zone"),
  CRON_SECRET: z.string().min(16),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  INGEST_FAULT_INJECTION: z
    .enum(["0", "1"])
    .default("0")
    .transform((v) => v === "1"),
  // Dev-only: accept SNS messages without checking the RSA signature (the
  // envelope, cert host and topic checks still run). Ignored in production.
  SNS_SIGNATURE_BYPASS: z
    .enum(["0", "1"])
    .default("0")
    .transform((v) => v === "1"),
});

/** True only outside production: dev-only switches never apply in prod. */
export function devFlag(value: boolean): boolean {
  return value && process.env.NODE_ENV !== "production";
}

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

/** Parses process.env on first call and throws naming each invalid variable. */
export function getEnv(): Env {
  if (cached) return cached;
  const result = schema.safeParse(process.env);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment variables: ${details}`);
  }
  cached = result.data;
  return cached;
}

/** Lazy view of the validated environment; parsing happens on first access. */
export const env: Env = new Proxy({} as Env, {
  get: (_target, key) => getEnv()[key as keyof Env],
});
