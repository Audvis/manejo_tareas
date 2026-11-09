import { describe, expect, it } from "vitest";
import java from "../../../fixtures/cloudwatch-logs/java_stack.json";
import json from "../../../fixtures/cloudwatch-logs/json_structured.json";
import node from "../../../fixtures/cloudwatch-logs/node_multiline.json";
import python from "../../../fixtures/cloudwatch-logs/python_traceback.json";
import { groupLogEvents } from "./group";

describe("groupLogEvents (AC 45)", () => {
  it("rebuilds Node multi-line traces into one event each", () => {
    const groups = groupLogEvents(node.logEvents);
    expect(groups).toHaveLength(4); // INFO line + 2 TypeErrors + ECONNREFUSED
    const first = groups[1]!;
    expect(first.id).toBe(node.logEvents[1]!.id);
    expect(first.groupedIds).toEqual(
      node.logEvents.slice(1, 6).map((e) => e.id),
    );
    expect(first.message.split("\n")).toHaveLength(5);
    expect(first.message).toContain("at computeInvoice");
    expect(first.message.endsWith("\n")).toBe(false);
    expect(groups[2]!.groupedIds).toHaveLength(4);
    expect(groups[3]!.message).toContain("ECONNREFUSED");
  });

  it("groups a Python traceback up to its terminal line", () => {
    const groups = groupLogEvents(python.logEvents);
    expect(groups).toHaveLength(2);
    expect(
      groups[0]!.message.startsWith("Traceback (most recent call last):"),
    ).toBe(true);
    expect(groups[0]!.message.endsWith("KeyError: 'price'")).toBe(true);
    expect(groups[0]!.groupedIds).toHaveLength(8);
    expect(groups[1]!.message).toContain("Retrying record");
  });

  it("groups Java traces including Caused by and '... n more'", () => {
    const groups = groupLogEvents(java.logEvents);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.message).toContain(
      "Caused by: java.sql.SQLTimeoutException",
    );
    expect(groups[0]!.message.endsWith("... 2 more")).toBe(true);
  });

  it("keeps independent JSON lines separate", () => {
    expect(groupLogEvents(json.logEvents)).toHaveLength(4);
  });

  it("does not merge continuation lines after a gap > 1 s", () => {
    const groups = groupLogEvents([
      { id: "1", timestamp: 1000, message: "TypeError: x" },
      { id: "2", timestamp: 2500, message: "    at f (a.js:1:1)" },
    ]);
    expect(groups).toHaveLength(2);
  });

  it("sorts by (timestamp, id) before grouping", () => {
    const groups = groupLogEvents([
      { id: "2", timestamp: 1001, message: "    at f (a.js:1:1)" },
      { id: "1", timestamp: 1000, message: "TypeError: x" },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.groupedIds).toEqual(["1", "2"]);
  });
});
