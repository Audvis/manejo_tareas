import { computeFingerprint } from "../fingerprint";
import {
  buildNormalizedError,
  firstLine,
  type NormalizeResult,
} from "../normalized";
import { regionFromArn } from "./cert-url";
import {
  AlarmMessageSchema,
  type AlarmMessage,
  type SnsEnvelope,
} from "./schemas";

// design §8.8 (CWA-3…6, AC 43): SNS envelope → subscription / alarm
// occurrence / alarm_ok signal / generic notification.

export type SnsNormalizeOptions = { ticketInsufficientData: boolean };

type Obj = Record<string, unknown>;

function str(v: unknown): string | undefined {
  if (typeof v === "string" && v !== "") return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return undefined;
}

/** CloudWatch writes `2026-10-30T10:05:12.345+0000`; make it ISO-parsable. */
function parseAwsTime(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const d = new Date(value.replace(/([+-]\d{2})(\d{2})$/, "$1:$2"));
  return Number.isNaN(d.getTime()) ? undefined : d;
}

export function alarmConsoleUrl(region: string, alarmName: string): string {
  return `https://${region}.console.aws.amazon.com/cloudwatch/home?region=${region}#alarmsV2:alarm/${encodeURIComponent(alarmName)}`;
}

function alarmFingerprint(alarm: AlarmMessage, region: string | null): string {
  if (alarm.AlarmArn) return `alarm:${alarm.AlarmArn}`;
  return `alarm:${alarm.AWSAccountId ?? ""}:${region ?? ""}:${alarm.AlarmName}`;
}

function metricSummary(alarm: AlarmMessage): string {
  const t = (alarm.Trigger ?? {}) as Obj;
  const dims = Array.isArray(t.Dimensions)
    ? (t.Dimensions as Obj[])
        .map((d) => `${str(d.name) ?? "?"}=${str(d.value) ?? "?"}`)
        .join(", ")
    : "";
  const lines = [
    `Alarm: ${alarm.AlarmName}`,
    `State: ${alarm.OldStateValue ?? "?"} -> ${alarm.NewStateValue}`,
    `Reason: ${alarm.NewStateReason ?? ""}`,
  ];
  if (t.MetricName || t.Namespace) {
    lines.push(
      `Metric: ${str(t.Namespace) ?? "?"} ${str(t.MetricName) ?? "?"}${dims ? ` (${dims})` : ""}`,
      `Condition: ${str(t.Statistic) ?? str(t.ExtendedStatistic) ?? "?"} ${str(t.ComparisonOperator) ?? "?"} ${str(t.Threshold) ?? "?"} for ${str(t.EvaluationPeriods) ?? "?"} x ${str(t.Period) ?? "?"}s`,
    );
  }
  if (Array.isArray(t.Metrics))
    lines.push(`Metric math: ${JSON.stringify(t.Metrics)}`);
  return lines.join("\n");
}

function alarmOccurrence(
  envelope: SnsEnvelope,
  alarm: AlarmMessage,
): NormalizeResult {
  const region =
    (alarm.AlarmArn ? regionFromArn(alarm.AlarmArn) : null) ??
    regionFromArn(envelope.TopicArn);
  const t = (alarm.Trigger ?? {}) as Obj;
  const dimensions = Array.isArray(t.Dimensions)
    ? (t.Dimensions as Obj[]).map((d) => ({
        name: str(d.name) ?? null,
        value: str(d.value) ?? null,
      }))
    : [];
  const metric: Obj = {
    metricName: t.MetricName ?? null,
    namespace: t.Namespace ?? null,
    statistic: t.Statistic ?? t.ExtendedStatistic ?? null,
    dimensions,
    threshold: t.Threshold ?? null,
    comparisonOperator: t.ComparisonOperator ?? null,
    evaluationPeriods: t.EvaluationPeriods ?? null,
    period: t.Period ?? null,
    unit: t.Unit ?? null,
    treatMissingData: t.TreatMissingData ?? null,
  };
  if (Array.isArray(t.Metrics)) metric.metrics = t.Metrics;
  const tags: Record<string, string> = { alarm: alarm.AlarmName };
  if (str(t.Namespace)) tags.namespace = str(t.Namespace)!;
  if (str(t.MetricName)) tags.metric = str(t.MetricName)!;
  if (region) tags.region = region;

  return {
    kind: "occurrences",
    events: [
      buildNormalizedError({
        source: "cloudwatch_alarm",
        fingerprint: alarmFingerprint(alarm, region),
        externalId: alarm.AlarmArn,
        sourceEventId: envelope.MessageId,
        title: `CloudWatch alarm: ${alarm.AlarmName}`,
        message: alarm.NewStateReason ?? alarm.AlarmName,
        errorType: "CloudWatchAlarm",
        level: "error",
        service: str(t.Namespace),
        occurredAt:
          parseAwsTime(alarm.StateChangeTime) ??
          parseAwsTime(envelope.Timestamp) ??
          new Date(),
        stackFrames: [],
        stackRaw: metricSummary(alarm),
        tags,
        contexts: {
          aws: {
            accountId: alarm.AWSAccountId ?? null,
            region,
            regionName: alarm.Region ?? null,
            alarmArn: alarm.AlarmArn ?? null,
            oldState: alarm.OldStateValue ?? null,
            newState: alarm.NewStateValue,
            topicArn: envelope.TopicArn,
          },
          metric,
        },
        extra: {
          description: alarm.AlarmDescription ?? null,
          subject: envelope.Subject ?? null,
        },
        sourceUrl: region
          ? alarmConsoleUrl(region, alarm.AlarmName)
          : undefined,
      }),
    ],
  };
}

function parseAlarm(message: string): AlarmMessage | null {
  try {
    const parsed = AlarmMessageSchema.safeParse(JSON.parse(message));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function normalizeSns(
  envelope: SnsEnvelope,
  options: SnsNormalizeOptions,
): NormalizeResult {
  if (envelope.Type === "SubscriptionConfirmation") {
    return {
      kind: "subscription",
      subscribeUrl: envelope.SubscribeURL,
      topicArn: envelope.TopicArn,
    };
  }
  if (envelope.Type === "UnsubscribeConfirmation") {
    return { kind: "ignored", reason: "unsubscribe_confirmation" };
  }

  const alarm = parseAlarm(envelope.Message);
  if (alarm) {
    const region =
      (alarm.AlarmArn ? regionFromArn(alarm.AlarmArn) : null) ??
      regionFromArn(envelope.TopicArn);
    if (alarm.NewStateValue === "OK") {
      return {
        kind: "signal",
        signal: "alarm_ok",
        fingerprint: alarmFingerprint(alarm, region),
        details: {
          source: "CloudWatch",
          reason: alarm.NewStateReason ?? null,
          at: alarm.StateChangeTime ?? envelope.Timestamp,
        },
      };
    }
    if (
      alarm.NewStateValue === "INSUFFICIENT_DATA" &&
      !options.ticketInsufficientData
    ) {
      return { kind: "ignored", reason: "insufficient_data" };
    }
    return alarmOccurrence(envelope, alarm);
  }

  // Not an alarm: generic notification (CWA-6).
  const subject = envelope.Subject?.trim() || undefined;
  return {
    kind: "occurrences",
    events: [
      buildNormalizedError({
        source: "cloudwatch_alarm",
        fingerprint: computeFingerprint({
          source: "sns",
          scope: envelope.TopicArn,
          message: `${subject ?? ""}\n${envelope.Message}`,
          frames: [],
        }),
        sourceEventId: envelope.MessageId,
        title: subject ?? firstLine(envelope.Message),
        message: envelope.Message,
        level: "error",
        occurredAt: parseAwsTime(envelope.Timestamp) ?? new Date(),
        tags: {},
        contexts: {
          aws: {
            topicArn: envelope.TopicArn,
            region: regionFromArn(envelope.TopicArn),
          },
        },
        extra: { subject: subject ?? null },
      }),
    ],
  };
}
