# Design review: Jira clone (design.md, revision 5, confirmation pass)

Scope: confirm the fixes in design.md §22 for the fourth review (1 MEDIUM, 1 NIT). I also re-checked the three areas changed in revision 4 (board rank ordering, stranded pending deliveries, `ActionResult.fieldErrors`) to make sure revision 5 did not reopen them. I traced the new `private.rank_after` body by hand against every fixture. No SQL was executed (no Docker).

**Verdict: APPROVED** (0 HIGH, 0 MEDIUM, 0 NIT)

---

## Status of the fourth-review findings

| # | Sev | Status | Evidence |
|---|---|---|---|
| 1 | MED | Resolved | §4.8 `move_ticket` row now says `rank_after` returns exactly `generateKeyBetween(p_max, null)` and that repeated null-rank moves do not make keys longer. The full plpgsql body follows the table and matches the proposed port. The "keys grow by one character" sentence is gone (grep for `grow` finds only §17.32, which now says "these paths never grow keys"). §14 pgTAP `004_ticket_invariants` has the eight fixture cases plus a 100-move length check. `domain/rank.test.ts` asserts the same fixtures against `generateKeyBetween`, so the port and the library cannot drift. `rank_after(text)` is still granted to `authenticated` (§5.0), and `service_role` has execute on all of `private`. |
| 2 | NIT | Applied | §8.1 `failStrandedDeliveries` statement ends `returning id, organization_id, integration_id`, which matches the §2.3 signature and the `{deliveryId, integrationId}` log. |

## Status of the third-review fixes (revision 4 areas)

| Area | Status | Evidence |
|---|---|---|
| Board rank ordering (equal-rank crash) | Still resolved | `moveTicket({ticketId,statusKey,afterId,beforeId})` → `resolveDropRank` → `planDropRank`. On a tie or inversion it rebalances through `set_column_ranks` and then plans again, with the step 4 fallback. The client never calls `generateKeyBetween`. Revision 5 only changed `rank_after`. |
| Stranded pending deliveries | Still resolved | §8.3 step 1 commits `attempts + 1` on its own. §8.1 runs `failStrandedDeliveries` (`attempts >= 3`) before `listDueWork` (`attempts < 3`). `isRetryable` and `retryableFilter` include `pending` older than 5 minutes. `retry.test.ts` and `cron.test.ts` cover the cases. |
| `ActionResult.fieldErrors` | Still resolved | One `FieldError = { key; values? }` and `fieldErrors?: Record<string, FieldError[]>` in `src/lib/domain/result.ts`, referenced by §6.3 and §11. |

---

## Findings

None.

---

## Verified assumptions

- **`rank_after` port matches `incrementInteger`.** I traced the body for each fixture:
  - `null → a0`.
  - `a0 → a1`. `a0VVV → a1`: the integer length for head `a` is 2, so the `VVV` fraction is ignored.
  - `a1V → a2`. `b0z → b10`: the last digit carries and the middle digit increments.
  - `az → b00`: full carry, `b` > `a`, so a `0` digit is appended.
  - `Yzz → Z0`: full carry, `Z` < `a`, so one digit is dropped.
  - `Zz → a0`: the special case for head `Z`.

  These match the library values the prior review recorded from `fractional-indexing@4.0.0`.
- **Monotonic and bounded.** The result always has a larger integer part than `p_max`, so it sorts strictly after the column max under `collate "C"`. It has no fractional part, so its length depends only on the integer part. 100 moves from `a0` reach `b..` at most, which is 3 characters and consistent with the pgTAP length check. The `p_max || 'V'` fallback is reachable only at head `z` with every digit `z`.
- **PL/pgSQL edge cases.** `for i in reverse N..1` with `N = 0` runs no iterations. `digs[1:0]` yields an empty array. That is unreachable anyway, because head `Z` with one digit returns `a0` before the pop. `ascii`, `chr`, `strpos`, `substr`, and `regexp_split_to_array` are in `pg_catalog`, so `search_path = ''` does not break them. `immutable` is correct because there are no table reads.
- **Valid-input precondition.** The design states that every stored rank comes from the library or this function, so the head is always a letter and the integer part is complete. The column max passed in therefore always satisfies the function's assumptions.
- **No regression in the revision 4 areas** (see the table above).

## Unverified or wrong assumptions

- **Unverified (unchanged, accepted by the design)**: the CloudWatch Logs filter term `?"    at "` (README instruction to test with `aws logs test-metric-filter`), the `supabase_auth_admin` trigger (§15 step 8), and Sentry `lastEvent.id` (§17.28). None of these blocks implementation.
- **Not executed**: the `rank_after` SQL was hand-traced, not run. The pgTAP fixtures in §14 will catch any transcription error on the first `supabase test db` run.
