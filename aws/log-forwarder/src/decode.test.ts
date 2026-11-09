import { gzipSync } from "node:zlib";
import type { CloudWatchLogsEvent } from "aws-lambda";
import { describe, expect, it } from "vitest";
import control from "../../../fixtures/cloudwatch-logs/control_message.json";
import node from "../../../fixtures/cloudwatch-logs/node_multiline.json";
import { decodeLogsEvent } from "./decode";

function encode(data: unknown): CloudWatchLogsEvent {
  return {
    awslogs: {
      data: gzipSync(Buffer.from(JSON.stringify(data))).toString("base64"),
    },
  };
}

describe("decodeLogsEvent", () => {
  it("decodes base64(gzip(JSON)) subscription payloads", () => {
    const decoded = decodeLogsEvent(encode(node));
    expect(decoded).not.toBeNull();
    expect(decoded!.logGroup).toBe("/aws/lambda/billing-api");
    expect(decoded!.logEvents).toHaveLength(node.logEvents.length);
    expect(decoded!.logEvents[1]!.message).toContain("Unhandled TypeError");
  });

  it("drops CONTROL_MESSAGE health checks", () => {
    expect(decodeLogsEvent(encode(control))).toBeNull();
  });
});
