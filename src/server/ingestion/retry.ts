import "server-only";
import { randomUUID } from "node:crypto";
import type { DeliveryStatus } from "@/lib/domain/enums";
import { scopedDb } from "@/server/db/scoped";
import { log } from "@/server/log";
import { BATCH_BUDGET_MS, STRANDED_AFTER_MS } from "./constants";
import { processDelivery, scheduleEnrichment } from "./pipeline";

// design §4.7 / §4.8 (ING-7): one definition of "retryable", shared by the UI
// buttons, retryDeliveries and the cron.

export { STRANDED_AFTER_MS };

const MAX_RETRY = 100;

export type RetryableFields = {
  status: DeliveryStatus;
  status_reason: string | null;
  received_at: string;
};

export function isRetryable(
  delivery: RetryableFields,
  now = new Date(),
): boolean {
  if (delivery.status === "failed") return true;
  if (delivery.status === "ignored")
    return delivery.status_reason === "project_archived";
  if (delivery.status === "pending") {
    return (
      new Date(delivery.received_at).getTime() <
      now.getTime() - STRANDED_AFTER_MS
    );
  }
  return false;
}

/** The PostgREST `.or(...)` filter matching isRetryable. */
export function retryableFilter(now = new Date()): string {
  const before = new Date(now.getTime() - STRANDED_AFTER_MS).toISOString();
  return `status.eq.failed,and(status.eq.ignored,status_reason.eq.project_archived),and(status.eq.pending,received_at.lt."${before}")`;
}

export type RetryResult = {
  id: string;
  status: DeliveryStatus | "skipped" | "not_found";
  error?: string;
};

export async function retryDeliveries(input: {
  orgId: string;
  integrationId: string;
  deliveryIds: string[] | "all_retryable";
}): Promise<RetryResult[]> {
  const db = scopedDb(input.orgId);
  const now = new Date();
  let query = db
    .from("integration_deliveries")
    .select("id, status, status_reason, received_at")
    .eq("integration_id", input.integrationId)
    .or(retryableFilter(now))
    .order("received_at", { ascending: true })
    .limit(MAX_RETRY);
  if (input.deliveryIds !== "all_retryable") {
    query = query.in("id", input.deliveryIds.slice(0, MAX_RETRY));
  }
  const { data, error } = await query;
  if (error) throw new Error(`retry selection failed: ${error.message}`);
  const due = data ?? [];
  const dueIds = new Set(due.map((d) => d.id));

  const results: RetryResult[] = [];
  if (input.deliveryIds !== "all_retryable") {
    for (const id of input.deliveryIds) {
      if (!dueIds.has(id)) results.push({ id, status: "skipped" });
    }
  }
  const started = Date.now();
  const requestId = randomUUID();
  for (const delivery of due) {
    if (Date.now() - started > BATCH_BUDGET_MS) {
      results.push({ id: delivery.id, status: "skipped" });
      continue;
    }
    const outcome = await processDelivery(db, delivery.id, { requestId });
    scheduleEnrichment(db, outcome);
    results.push({
      id: delivery.id,
      status: outcome.status,
      error: outcome.error,
    });
  }
  log.info("ingest.retry", {
    requestId,
    orgId: input.orgId,
    integrationId: input.integrationId,
    outcome: `${results.filter((r) => r.status === "processed").length}/${results.length}`,
  });
  return results;
}
