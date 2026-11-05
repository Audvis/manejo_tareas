import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";

// design §4.8: board ordering with fractional-indexing keys. The client never
// calls generateKeyBetween directly, because it throws when the neighbors are
// equal or inverted; it goes through planDropRank instead.

export type DropRankPlan = { rank: string } | { rebalance: true };

/**
 * Rank for a card dropped between `after` (the card above) and `before` (the
 * card below). Equal or inverted neighbors ask for a column rebalance instead
 * of throwing.
 */
export function planDropRank(
  after: string | null,
  before: string | null,
): DropRankPlan {
  if (after === null || before === null || after < before) {
    return { rank: generateKeyBetween(after, before) };
  }
  return { rebalance: true };
}

/** `n` fresh, strictly increasing keys for a whole column. */
export function rebalanceKeys(n: number): string[] {
  return generateNKeysBetween(null, null, n);
}
