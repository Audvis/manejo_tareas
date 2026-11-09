import { describe, expect, it } from "vitest";
import {
  DEFAULT_PRIORITY_RULES,
  mapPriority,
  type PriorityRule,
} from "./priority";

describe("mapPriority (§8.5)", () => {
  it.each([
    ["fatal", "highest"],
    ["error", "high"],
    ["warning", "medium"],
    ["info", "low"],
    ["debug", "low"],
  ] as const)("default rules: %s → %s", (level, priority) => {
    expect(
      mapPriority(level, "production", DEFAULT_PRIORITY_RULES, "medium"),
    ).toBe(priority);
  });

  it("environment rules match only listed environments", () => {
    const rules: PriorityRule[] = [
      { levels: ["error"], environments: ["staging"], priority: "low" },
      ...DEFAULT_PRIORITY_RULES,
    ];
    expect(mapPriority("error", "staging", rules, "medium")).toBe("low");
    expect(mapPriority("error", "production", rules, "medium")).toBe("high");
    expect(mapPriority("error", undefined, rules, "medium")).toBe("high");
  });

  it("first match wins", () => {
    const rules: PriorityRule[] = [
      { priority: "lowest" },
      { levels: ["fatal"], priority: "highest" },
    ];
    expect(mapPriority("fatal", null, rules, "medium")).toBe("lowest");
  });

  it("falls back to the integration default", () => {
    expect(mapPriority("error", null, [], "medium")).toBe("medium");
    expect(
      mapPriority(
        "debug",
        null,
        [{ levels: ["fatal"], priority: "highest" }],
        "low",
      ),
    ).toBe("low");
  });
});
