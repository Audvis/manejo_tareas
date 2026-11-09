import { describe, expect, it } from "vitest";
import { chunkEvents } from "../../../../aws/log-forwarder/src/chunk";
import { groupLogEvents } from "../../../../aws/log-forwarder/src/group";
import java from "../../../../fixtures/cloudwatch-logs/java_stack.json";
import json from "../../../../fixtures/cloudwatch-logs/json_structured.json";
import node from "../../../../fixtures/cloudwatch-logs/node_multiline.json";
import python from "../../../../fixtures/cloudwatch-logs/python_traceback.json";
import { consoleEncode, logsConsoleUrl } from "./console-url";
import { mapLogLevel, normalizeLogsBatch } from "./normalize";
import { LogsBatchSchema, type LogsBatch } from "./schemas";

type Fixture = typeof node;

/** What the Lambda would send for a decoded subscription payload. */
function toBatch(fixture: Fixture): LogsBatch {
  const [chunk] = chunkEvents(
    {
      owner: fixture.owner,
      region: "us-east-1",
      logGroup: fixture.logGroup,
      logStream: fixture.logStream,
      subscriptionFilters: fixture.subscriptionFilters,
    },
    groupLogEvents(fixture.logEvents),
  );
  return LogsBatchSchema.parse(chunk!.body);
}

function occurrences(
  fixture: Fixture,
  minLevel: "error" | "warning" | "debug" = "error",
) {
  const result = normalizeLogsBatch(toBatch(fixture), { minLevel });
  if (result.kind !== "occurrences")
    throw new Error(`expected occurrences, got ${result.kind}`);
  return result.events;
}

describe("normalizeLogsBatch (§8.9)", () => {
  it("Node batch: one event per error, repeats share a fingerprint, INFO dropped", () => {
    const events = occurrences(node);
    expect(events).toHaveLength(3);
    const [a, b, c] = events as [
      (typeof events)[0],
      (typeof events)[0],
      (typeof events)[0],
    ];
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(c.fingerprint).not.toBe(a.fingerprint);
    expect(a).toMatchObject({
      source: "cloudwatch_logs",
      level: "error",
      errorType: "TypeError",
      service: "/aws/lambda/billing-api",
      sourceEventId: node.logEvents[1]!.id,
      tags: { awsRequestId: "3f6a9c1e-2b4d-4e8f-a1c3-5d7e9f0a2b4c" },
    });
    expect(a.title).toBe(
      "TypeError: Cannot read properties of undefined (reading 'total') while billing order 81723",
    );
    expect(a.stackFrames[0]!.function).toBe("computeInvoice");
    expect(a.contexts.aws).toMatchObject({
      accountId: "123456789012",
      region: "us-east-1",
      logGroup: "/aws/lambda/billing-api",
    });
    expect(a.occurredAt.getTime()).toBe(node.logEvents[1]!.timestamp);
    expect(a.rawFragment).toMatchObject({ id: node.logEvents[1]!.id });
    expect(c.message).toBe("connect ECONNREFUSED 10.0.4.21:5432");
  });

  it("minLevel debug keeps the INFO line", () => {
    expect(occurrences(node, "debug")).toHaveLength(4);
  });

  it("only info lines → ignored no_error_lines", () => {
    const onlyInfo = { ...node, logEvents: node.logEvents.slice(0, 1) };
    expect(
      normalizeLogsBatch(toBatch(onlyInfo), { minLevel: "error" }),
    ).toEqual({
      kind: "ignored",
      reason: "no_error_lines",
    });
  });

  it("Python and Java traces parse with innermost-first frames", () => {
    const [py] = occurrences(python as Fixture);
    expect(py).toMatchObject({ errorType: "KeyError", level: "error" });
    expect(py!.stackFrames[0]!.function).toBe("compute_total");
    const [jv] = occurrences(java as Fixture);
    expect(jv!.errorType).toBe("java.sql.SQLTimeoutException");
    expect(jv!.stackRaw).toContain("Caused by:");
  });

  it("JSON-structured lines: pino numeric and string levels, tags and extra", () => {
    const events = occurrences(json as Fixture, "warning");
    expect(events.map((e) => e.level)).toEqual(["error", "error", "warning"]);
    const pino = events[0]!;
    expect(pino).toMatchObject({
      message: "Payment provider timeout after 8000ms",
      errorType: "TimeoutError",
      environment: "production",
      tags: {
        requestId: "req-7781",
        userId: "usr_4821",
        environment: "production",
      },
    });
    expect(pino.stackFrames[0]!.function).toBe("PaymentClient.charge");
    expect(pino.extra).toMatchObject({ hostname: "checkout-7c9d", pid: 1 });
    const winston = events[1]!;
    expect(winston.errorType).toBe("Error");
    expect(winston.extra).toMatchObject({ service: "mailer" });
  });

  it("mapLogLevel", () => {
    expect([60, 50, 40, 30, 20, 10].map(mapLogLevel)).toEqual([
      "fatal",
      "error",
      "warning",
      "info",
      "debug",
      "debug",
    ]);
    expect(
      ["CRITICAL", "err", "WARN", "notice", "trace"].map(mapLogLevel),
    ).toEqual(["fatal", "error", "warning", "info", "debug"]);
  });
});

describe("logsConsoleUrl (CWL-7)", () => {
  it("double-encodes the log group and stream", () => {
    expect(consoleEncode("/aws/lambda/billing-api")).toBe(
      "$252Faws$252Flambda$252Fbilling-api",
    );
    const url = logsConsoleUrl({
      region: "us-east-1",
      logGroup: "/aws/lambda/billing-api",
      logStream: "2026/10/30/[$LATEST]abc",
      timestamp: 1_793_355_121_123,
    });
    expect(url).toBe(
      "https://us-east-1.console.aws.amazon.com/cloudwatch/home?region=us-east-1" +
        "#logsV2:log-groups/log-group/$252Faws$252Flambda$252Fbilling-api" +
        "/log-events/2026$252F10$252F30$252F$255B$2524LATEST$255Dabc" +
        "$3Fstart$3D1793355061123$26end$3D1793355181123",
    );
  });
});
