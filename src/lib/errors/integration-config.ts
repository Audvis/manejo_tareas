import { z } from "zod";
import {
  ERROR_LEVELS,
  TICKET_PRIORITIES,
  type IntegrationType,
} from "@/lib/domain/enums";
import { DEFAULT_PRIORITY_RULES } from "./priority";

// design §8.2: integrations.config per type. Validated by the create/update
// server actions; ingestion reads it with readIntegrationConfig, which falls
// back to the defaults for any invalid field so a bad stored value never
// blocks ingestion.

export const SNS_TOPIC_ARN =
  /^arn:aws(-cn|-us-gov)?:sns:[a-z0-9-]+:\d{12}:[A-Za-z0-9_-]{1,256}$/;

export const PriorityRuleSchema = z.object({
  levels: z.array(z.enum(ERROR_LEVELS)).max(5).optional(),
  environments: z.array(z.string().trim().min(1).max(64)).max(20).optional(),
  priority: z.enum(TICKET_PRIORITIES),
});

export const SOURCE_LABEL: Record<IntegrationType, string> = {
  sentry: "sentry",
  cloudwatch_sns: "cloudwatch",
  cloudwatch_logs: "cloudwatch",
  generic_webhook: "webhook",
};

const common = {
  priorityRules: z.array(PriorityRuleSchema).max(20),
  occurrenceCommentWindowMinutes: z.number().int().min(5).max(10_080),
  ignoreEnvironments: z.array(z.string().trim().min(1).max(64)).max(20),
  ticketLabels: z.array(z.string().trim().min(1).max(50)).max(10),
};

const sentryBaseUrl = z.url().refine((value) => {
  const url = new URL(value);
  return (
    url.protocol === "https:" ||
    (url.protocol === "http:" &&
      (url.hostname === "localhost" || url.hostname === "127.0.0.1"))
  );
}, "https only (http allowed for localhost)");

export const SentryConfigSchema = z.object({
  ...common,
  sentryBaseUrl,
  sentryOrgSlug: z
    .string()
    .regex(/^[a-z0-9-_]{1,64}$/)
    .optional(),
});

export const SnsConfigSchema = z.object({
  ...common,
  allowedTopicArns: z.array(z.string().regex(SNS_TOPIC_ARN)).max(10),
  ticketInsufficientData: z.boolean(),
});

export const LogsConfigSchema = z.object({
  ...common,
  minLevel: z.enum(ERROR_LEVELS),
});

export const GenericConfigSchema = z.object(common);

export const CONFIG_SCHEMAS = {
  sentry: SentryConfigSchema,
  cloudwatch_sns: SnsConfigSchema,
  cloudwatch_logs: LogsConfigSchema,
  generic_webhook: GenericConfigSchema,
} as const;

export type SentryConfig = z.infer<typeof SentryConfigSchema>;
export type SnsConfig = z.infer<typeof SnsConfigSchema>;
export type LogsConfig = z.infer<typeof LogsConfigSchema>;
export type GenericConfig = z.infer<typeof GenericConfigSchema>;
export type IntegrationConfig =
  SentryConfig | SnsConfig | LogsConfig | GenericConfig;

export type ConfigFor<T extends IntegrationType> = z.infer<
  (typeof CONFIG_SCHEMAS)[T]
>;

export function defaultIntegrationConfig<T extends IntegrationType>(
  type: T,
): ConfigFor<T> {
  const base = {
    priorityRules: DEFAULT_PRIORITY_RULES.map((r) => ({ ...r })),
    occurrenceCommentWindowMinutes: 60,
    ignoreEnvironments: [] as string[],
    ticketLabels: ["error", SOURCE_LABEL[type]],
  };
  switch (type) {
    case "sentry":
      return { ...base, sentryBaseUrl: "https://sentry.io" } as ConfigFor<T>;
    case "cloudwatch_sns":
      return {
        ...base,
        allowedTopicArns: [],
        ticketInsufficientData: false,
      } as ConfigFor<T>;
    case "cloudwatch_logs":
      return { ...base, minLevel: "error" } as ConfigFor<T>;
    default:
      return base as ConfigFor<T>;
  }
}

/** Stored config → typed config; each invalid or missing field uses its default. */
export function readIntegrationConfig<T extends IntegrationType>(
  type: T,
  raw: unknown,
): ConfigFor<T> {
  const defaults = defaultIntegrationConfig(type) as Record<string, unknown>;
  const schema = CONFIG_SCHEMAS[type] as unknown as z.ZodObject<
    Record<string, z.ZodType>
  >;
  const input =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const out: Record<string, unknown> = { ...defaults };
  for (const [key, field] of Object.entries(schema.shape)) {
    if (!(key in input)) continue;
    const parsed = field.safeParse(input[key]);
    if (parsed.success) out[key] = parsed.data;
  }
  return out as ConfigFor<T>;
}
