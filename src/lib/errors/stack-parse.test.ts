import { describe, expect, it } from "vitest";
import javaFixture from "../../../fixtures/cloudwatch-logs/java_stack.json";
import nodeFixture from "../../../fixtures/cloudwatch-logs/node_multiline.json";
import pythonFixture from "../../../fixtures/cloudwatch-logs/python_traceback.json";
import {
  detectLevel,
  parseStack,
  parseTextLog,
  stripLambdaPrefix,
} from "./stack-parse";

const join = (events: { message: string }[]) =>
  events.map((e) => e.message.replace(/\n$/, "")).join("\n");

describe("parseStack", () => {
  it("Node: header + frames, innermost first, in_app from the path", () => {
    const text = stripLambdaPrefix(
      join(nodeFixture.logEvents.slice(1, 6)),
    ).text;
    const stack = parseStack(text)!;
    expect(stack.language).toBe("node");
    expect(stack.errorType).toBe("TypeError");
    expect(stack.message).toBe(
      "Cannot read properties of undefined (reading 'total') while billing order 81723",
    );
    expect(stack.frames).toHaveLength(4);
    expect(stack.frames[0]).toMatchObject({
      function: "computeInvoice",
      filename: "/var/task/src/billing/invoice.js",
      lineno: 42,
      colno: 17,
      in_app: true,
    });
    expect(stack.frames[1]!.function).toBe("async handleOrder");
    expect(stack.frames[3]).toMatchObject({
      filename: "node:internal/process/task_queues",
      in_app: false,
    });
  });

  it("Python: frames reversed so frames[0] is the raising function", () => {
    const stack = parseStack(join(pythonFixture.logEvents.slice(0, 8)))!;
    expect(stack.language).toBe("python");
    expect(stack.errorType).toBe("KeyError");
    expect(stack.message).toBe("'price'");
    expect(stack.frames.map((f) => f.function)).toEqual([
      "compute_total",
      "process_order",
      "lambda_handler",
    ]);
    expect(stack.frames[0]).toMatchObject({
      lineno: 12,
      in_app: false,
      context_line: 'return sum(item["price"] * item["qty"] for item in items)',
    });
    expect(stack.frames[1]!.in_app).toBe(true);
  });

  it("Java: Caused by chain kept in raw, root cause names the error", () => {
    const stack = parseStack(join(javaFixture.logEvents))!;
    expect(stack.language).toBe("java");
    expect(stack.errorType).toBe("java.sql.SQLTimeoutException");
    expect(stack.message).toBe("Query timed out after 30000 ms");
    expect(stack.frames[0]).toMatchObject({
      module: "org.postgresql.jdbc.PgStatement",
      function: "executeInternal",
      filename: "PgStatement.java",
      lineno: 497,
      in_app: true,
    });
    expect(stack.frames[1]).toMatchObject({
      module: "com.demo.payments.LedgerRepository",
      function: "insertEntry",
    });
    expect(stack.raw).toContain(
      "com.demo.payments.PaymentProcessingException: Failed to capture payment 77120",
    );
    expect(stack.raw).toContain("Caused by: java.sql.SQLTimeoutException");
  });

  it("Java: JDK frames are not in_app", () => {
    const stack = parseStack(
      'Exception in thread "main" java.lang.IllegalStateException: boom\n\tat java.base/java.util.Objects.requireNonNull(Objects.java:233)\n\tat com.demo.App.main(App.java:9)',
    )!;
    expect(stack.errorType).toBe("java.lang.IllegalStateException");
    expect(stack.frames[0]).toMatchObject({
      module: "java.util.Objects",
      in_app: false,
    });
    expect(stack.frames[1]).toMatchObject({
      module: "com.demo.App",
      in_app: true,
    });
  });

  it("returns null for text without a stack", () => {
    expect(parseStack("just a message")).toBeNull();
    expect(parseStack("TypeError: no frames here")).toBeNull();
  });
});

describe("stripLambdaPrefix", () => {
  it("removes the runtime prefix and keeps the request id and level", () => {
    const out = stripLambdaPrefix(nodeFixture.logEvents[1]!.message);
    expect(out.requestId).toBe("3f6a9c1e-2b4d-4e8f-a1c3-5d7e9f0a2b4c");
    expect(out.level).toBe("error");
    expect(out.text.startsWith("Unhandled TypeError")).toBe(true);
  });
  it("leaves other lines untouched", () => {
    expect(stripLambdaPrefix("plain line")).toEqual({ text: "plain line" });
  });
});

describe("detectLevel", () => {
  it.each([
    ["FATAL out of memory", false, "fatal"],
    ["CRITICAL disk full", false, "fatal"],
    ["ERROR could not connect", false, "error"],
    ["Unhandled Exception", false, "error"],
    ["Traceback (most recent call last):", false, "error"],
    ["WARN slow query", false, "warning"],
    ["WARNING slow query", false, "warning"],
    ["INFO started", false, "info"],
    ["DEBUG cache hit", false, "debug"],
    ["TRACE enter", false, "debug"],
    ["nothing to see", false, "info"],
    ["INFO with a trace", true, "error"],
  ] as const)("%s → %s", (text, stack, level) => {
    expect(detectLevel(text, stack)).toBe(level);
  });

  it("parseTextLog combines the Lambda prefix level and the stack", () => {
    const parsed = parseTextLog(join(nodeFixture.logEvents.slice(1, 6)));
    expect(parsed.level).toBe("error");
    expect(parsed.tags.awsRequestId).toBe(
      "3f6a9c1e-2b4d-4e8f-a1c3-5d7e9f0a2b4c",
    );
    expect(parsed.frames).toHaveLength(4);
    const info = parseTextLog(nodeFixture.logEvents[0]!.message);
    expect(info.level).toBe("info");
    expect(info.frames).toEqual([]);
  });
});
