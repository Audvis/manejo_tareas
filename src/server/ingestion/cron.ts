import "server-only";
import { randomUUID } from "node:crypto";
import { adminBootstrap } from "@/server/db/bootstrap";
import { scopedDb } from "@/server/db/scoped";
import { log } from "@/server/log";
import { BATCH_BUDGET_MS } from "./constants";
import { enrichSentryEvent } from "./enrich-sentry";
import { processDelivery } from "./pipeline";

// design §8.1: the safety net behind inline processing. Stranded deliveries
// that already used their attempts are failed first (never reprocessed
// automatically), then due deliveries and pending enrichments are retried.

export type CronSummary = {
  requestId: string;
  stranded: number;
  processed: { id: string; status: string }[];
  enrichments: { id: string; status: string }[];
  skipped: number;
};

export async function runProcessPending(
  now = new Date(),
): Promise<CronSummary> {
  const requestId = randomUUID();
  const started = Date.now();
  const summary: CronSummary = {
    requestId,
    stranded: 0,
    processed: [],
    enrichments: [],
    skipped: 0,
  };

  const stranded = await adminBootstrap.failStrandedDeliveries(now);
  for (const row of stranded) {
    log.error("ingest.stranded", {
      requestId,
      orgId: row.organizationId,
      integrationId: row.integrationId,
      deliveryId: row.id,
    });
  }
  summary.stranded = stranded.length;

  const due = await adminBootstrap.listDueWork(now);
  for (const row of due.deliveries) {
    if (Date.now() - started > BATCH_BUDGET_MS) {
      summary.skipped++;
      continue;
    }
    const outcome = await processDelivery(
      scopedDb(row.organizationId),
      row.id,
      {
        requestId,
      },
    );
    summary.processed.push({ id: row.id, status: outcome.status });
  }

  for (const row of due.enrichments) {
    if (Date.now() - started > BATCH_BUDGET_MS) {
      summary.skipped++;
      continue;
    }
    const db = scopedDb(row.organizationId);
    const { data: event } = await db
      .from("error_events")
      .select("integration_id")
      .eq("id", row.eventId)
      .maybeSingle();
    const integration = event
      ? await adminBootstrap.getIntegrationForIngest(event.integration_id)
      : null;
    if (!integration || integration.organization_id !== row.organizationId) {
      summary.enrichments.push({ id: row.eventId, status: "skipped" });
      continue;
    }
    const status = await enrichSentryEvent(db, row.eventId, integration);
    summary.enrichments.push({ id: row.eventId, status });
  }

  log.info("ingest.cron", {
    requestId,
    outcome: `${summary.processed.length} deliveries, ${summary.enrichments.length} enrichments`,
    durationMs: Date.now() - started,
  });
  return summary;
}
