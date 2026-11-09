import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeSns } from "./normalize-alarm";
import { SnsEnvelopeSchema, type SnsEnvelope } from "./schemas";

const dir = resolve(import.meta.dirname, "../../../../fixtures/sns");
const fixture = (name: string): SnsEnvelope =>
  SnsEnvelopeSchema.parse(
    JSON.parse(readFileSync(resolve(dir, `${name}.json`), "utf8")),
  );
const options = { ticketInsufficientData: false };

describe("normalizeSns (§8.8)", () => {
  it("ALARM: all fields, region from the ARN, console URL (AC 43)", () => {
    const result = normalizeSns(fixture("alarm_notification_alarm"), options);
    expect(result.kind).toBe("occurrences");
    if (result.kind !== "occurrences") return;
    const e = result.events[0]!;
    expect(e).toMatchObject({
      source: "cloudwatch_alarm",
      fingerprint:
        "alarm:arn:aws:cloudwatch:us-east-1:123456789012:alarm:orders-latency-p99",
      externalId:
        "arn:aws:cloudwatch:us-east-1:123456789012:alarm:orders-latency-p99",
      sourceEventId: "0c3b9f5e-41a2-5d7e-9f80-3c2b1a0d9e8f",
      title: "CloudWatch alarm: orders-latency-p99",
      errorType: "CloudWatchAlarm",
      level: "error",
      service: "AWS/Lambda",
      sourceUrl:
        "https://us-east-1.console.aws.amazon.com/cloudwatch/home?region=us-east-1#alarmsV2:alarm/orders-latency-p99",
      tags: {
        alarm: "orders-latency-p99",
        namespace: "AWS/Lambda",
        metric: "Duration",
      },
    });
    expect(e.environment).toBeUndefined();
    expect(e.message).toContain("Threshold Crossed");
    expect(e.occurredAt.toISOString()).toBe("2026-10-30T10:05:12.345Z");
    expect(e.contexts.aws).toMatchObject({
      accountId: "123456789012",
      region: "us-east-1",
      regionName: "US East (N. Virginia)",
      oldState: "OK",
      newState: "ALARM",
    });
    expect(e.contexts.metric).toMatchObject({
      metricName: "Duration",
      namespace: "AWS/Lambda",
      statistic: "p99",
      threshold: 1.5,
      comparisonOperator: "GreaterThanThreshold",
      dimensions: [{ name: "FunctionName", value: "orders-api" }],
    });
    expect(e.stackFrames).toEqual([]);
    expect(e.stackRaw).toContain(
      "Metric: AWS/Lambda Duration (FunctionName=orders-api)",
    );
  });

  it("encodes alarm names in the console URL", () => {
    const base = fixture("alarm_notification_alarm");
    const message = JSON.parse(base.Message);
    message.AlarmName = "api 5xx/high";
    delete message.AlarmArn;
    const result = normalizeSns(
      { ...base, Message: JSON.stringify(message) },
      options,
    );
    if (result.kind !== "occurrences") throw new Error("expected occurrence");
    expect(result.events[0]!.sourceUrl).toMatch(
      /#alarmsV2:alarm\/api%205xx%2Fhigh$/,
    );
    expect(result.events[0]!.fingerprint).toBe(
      "alarm:123456789012:us-east-1:api 5xx/high",
    );
  });

  it("OK → alarm_ok signal on the same fingerprint", () => {
    expect(
      normalizeSns(fixture("alarm_notification_ok"), options),
    ).toMatchObject({
      kind: "signal",
      signal: "alarm_ok",
      fingerprint:
        "alarm:arn:aws:cloudwatch:us-east-1:123456789012:alarm:orders-latency-p99",
    });
  });

  it("INSUFFICIENT_DATA → ignored unless ticketInsufficientData", () => {
    const base = fixture("alarm_notification_alarm");
    const message = JSON.parse(base.Message);
    message.NewStateValue = "INSUFFICIENT_DATA";
    const env = { ...base, Message: JSON.stringify(message) };
    expect(normalizeSns(env, options)).toEqual({
      kind: "ignored",
      reason: "insufficient_data",
    });
    expect(normalizeSns(env, { ticketInsufficientData: true }).kind).toBe(
      "occurrences",
    );
  });

  it("plain notification → generic occurrence with a computed fingerprint", () => {
    const result = normalizeSns(fixture("plain_notification"), options);
    if (result.kind !== "occurrences") throw new Error("expected occurrence");
    const e = result.events[0]!;
    expect(e.title).toBe("Backup nocturno fallido");
    expect(e.level).toBe("error");
    expect(e.source).toBe("cloudwatch_alarm");
    expect(e.fingerprint).toMatch(/^sns:[0-9a-f]{64}$/);
    const again = normalizeSns(
      {
        ...fixture("plain_notification"),
        Message: fixture("plain_notification").Message.replace(
          "10.0.3.17",
          "10.0.9.9",
        ),
      },
      options,
    );
    if (again.kind !== "occurrences") throw new Error("expected occurrence");
    expect(again.events[0]!.fingerprint).toBe(e.fingerprint);
  });

  it("SubscriptionConfirmation → subscription; UnsubscribeConfirmation → ignored", () => {
    expect(
      normalizeSns(fixture("subscription_confirmation"), options),
    ).toMatchObject({
      kind: "subscription",
      topicArn: "arn:aws:sns:us-east-1:123456789012:demo-alarms",
    });
    const unsub = {
      ...fixture("subscription_confirmation"),
      Type: "UnsubscribeConfirmation",
    };
    expect(normalizeSns(unsub as SnsEnvelope, options)).toEqual({
      kind: "ignored",
      reason: "unsubscribe_confirmation",
    });
  });
});
