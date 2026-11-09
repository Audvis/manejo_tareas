// design §4.7 / §8.1: shared by isRetryable, retryableFilter, the cron and
// adminBootstrap. Kept in its own module so bootstrap.ts can import it
// without an import cycle through the pipeline.

/** A `pending` delivery older than this died mid-request (stranded). */
export const STRANDED_AFTER_MS = 5 * 60_000;
/** Inline processing budget (§8.1 step 11). */
export const INLINE_BUDGET_MS = 5000;
/** Retry and cron budget (§4.8, §8.1). */
export const BATCH_BUDGET_MS = 50_000;
export const MAX_AUTO_ATTEMPTS = 3;
