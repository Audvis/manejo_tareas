import { generateKeyBetween } from "fractional-indexing";
import { describe, expect, it } from "vitest";
import { planDropRank, rebalanceKeys } from "./rank";

// Same inputs and expected outputs as the private.rank_after case in
// supabase/tests/004_ticket_invariants.test.sql. If the SQL port and the
// library drift apart, one of the two suites fails.
const RANK_AFTER_FIXTURES: [string | null, string][] = [
  [null, "a0"],
  ["a0", "a1"],
  ["a0VVV", "a1"],
  ["az", "b00"],
  ["Zz", "a0"],
  ["b0z", "b10"],
  ["Yzz", "Z0"],
  ["a1V", "a2"],
];

function expectRank(plan: ReturnType<typeof planDropRank>): string {
  if (!("rank" in plan)) throw new Error("expected a rank");
  return plan.rank;
}

describe("planDropRank", () => {
  it("returns a key for an empty column", () => {
    expect(expectRank(planDropRank(null, null))).toBe("a0");
  });

  it("returns a key after the last card", () => {
    expect(expectRank(planDropRank("a0", null)) > "a0").toBe(true);
  });

  it("returns a key before the first card", () => {
    expect(expectRank(planDropRank(null, "a0")) < "a0").toBe(true);
  });

  it("returns a key strictly between two ordered neighbors", () => {
    const rank = expectRank(planDropRank("a0", "a1"));
    expect(rank > "a0" && rank < "a1").toBe(true);
  });

  it("asks for a rebalance on equal neighbors without throwing", () => {
    expect(() => planDropRank("a0", "a0")).not.toThrow();
    expect(planDropRank("a0", "a0")).toEqual({ rebalance: true });
  });

  it("asks for a rebalance on inverted neighbors without throwing", () => {
    expect(() => planDropRank("a2", "a1")).not.toThrow();
    expect(planDropRank("a2", "a1")).toEqual({ rebalance: true });
  });

  it("repairs a tie: rebalance then plan again gives strictly increasing ranks", () => {
    // Column [x: "a0", y: "a0"], drop a card between x and y.
    expect(planDropRank("a0", "a0")).toEqual({ rebalance: true });
    const [x, y] = rebalanceKeys(2) as [string, string];
    const dropped = expectRank(planDropRank(x, y));
    expect(x < dropped && dropped < y).toBe(true);
  });
});

describe("rebalanceKeys", () => {
  it.each([0, 1, 2, 10, 500])("returns %i strictly increasing keys", (n) => {
    const keys = rebalanceKeys(n);
    expect(keys).toHaveLength(n);
    for (let i = 1; i < keys.length; i++) {
      expect(keys[i - 1]! < keys[i]!).toBe(true);
    }
  });
});

describe("parity with SQL private.rank_after", () => {
  it.each(RANK_AFTER_FIXTURES)(
    "generateKeyBetween(%s, null) = %s",
    (input, expected) => {
      expect(generateKeyBetween(input, null)).toBe(expected);
    },
  );

  it("accepts SQL rank_after outputs as neighbors", () => {
    for (const [, key] of RANK_AFTER_FIXTURES) {
      expect(() => generateKeyBetween(key, null)).not.toThrow();
      expect(() => generateKeyBetween(null, key)).not.toThrow();
    }
    const between = generateKeyBetween("a1", "b00");
    expect(between > "a1" && between < "b00").toBe(true);
  });
});
