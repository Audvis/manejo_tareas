import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { after, NextResponse } from "next/server";
import type { DeliveryStatus } from "@/lib/domain/enums";
import { readIntegrationConfig } from "@/lib/errors/integration-config";
import type { NormalizedError, NormalizeResult } from "@/lib/errors/normalized";
import { stripNul } from "@/lib/errors/sanitize";
import { adminBootstrap } from "@/server/db/bootstrap";
import { scopedDb, type ScopedDb } from "@/server/db/scoped";
import { readBodyLimited } from "@/server/http/read-body";
import { log } from "@/server/log";
import { ADAPTERS } from "./adapters";
import { confirmSnsSubscription } from "./adapters/sns";
import {
  IngestError,
  type Adapter,
  type IngestIntegration,
} from "./adapters/types";
import { applyOccurrence, type OccurrenceGroup } from "./apply";
import { INLINE_BUDGET_MS } from "./constants";
import { enrichSentryEvent } from "./enrich-sentry";

// design §8.1 (handleWebhook, steps 1–13) and §8.3 (processDelivery).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Allow-listed request headers stored with a delivery (never signatures). */
const STORED_HEADERS = [
  "content-type",
  "user-agent",
  "sentry-hook-resource",
  "sentry-hook-timestamp",
  "request-id",
  "x-amz-sns-message-type",
  "x-amz-sns-message-id",
  "x-amz-sns-topic-arn",
  "x-webhook-id",
  "x-webhook-timestamp",
];
const MAX_LAST_ERROR = 2000;
const NUL = String.fromCharCode(0);

function storedHeaders(headers: Headers): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of STORED_HEADERS) {
    const value = headers.get(name);
    if (value !== null) out[name] = value.slice(0, 500);
  }
  return out;
}

/** Strips anything that looks like a credential and caps the length (§8.3 step 6). */
export function sanitizeError(code: string, detail: string): string {
  const clean = detail
    .replace(/mt_[A-Za-z0-9_-]+/g, "mt_[redacted]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replaceAll(NUL, "");
  return `${code}:${clean}`.slice(0, MAX_LAST_ERROR);
}

type DbError = { code?: string; message?: string };

function isUnavailable(error: DbError, status?: number): boolean {
  const code = error.code ?? "";
  if (
    status !== undefined &&
    (status === 0 || (status >= 502 && status <= 504))
  ) {
    return true;
  }
  if (code.startsWith("08") || code === "57P01" || code === "57014")
    return true;
  return (
    code === "" &&
    /fetch failed|ECONNREFUSED|network|timed? ?out/i.test(error.message ?? "")
  );
}

function respond(
  requestId: string,
  status: number,
  body: Record<string, unknown>,
): NextResponse {
  return NextResponse.json(body, {
    status,
    headers: { "x-request-id": requestId },
  });
}

// ---------------------------------------------------------------------------
// processDelivery (§8.3)
// ---------------------------------------------------------------------------

export type ProcessOutcome = {
  deliveryId: string;
  status: DeliveryStatus | "not_found";
  error?: string;
  /** error_events ids whose Sentry enrichment is pending (run in after()). */
  enrich: string[];
  integration?: IngestIntegration;
};

type DeliveryRow = {
  id: string;
  integration_id: string;
  attempts: number;
  raw_body: unknown;
  raw_text: string | null;
  request_headers: unknown;
};

/** Step 1: attempts + 1, committed on its own before anything else. */
async function claimAttempt(
  db: ScopedDb,
  deliveryId: string,
): Promise<DeliveryRow | null> {
  for (let i = 0; i < 3; i++) {
    const { data: current, error } = await db
      .from("integration_deliveries")
      .select("id, attempts")
      .eq("id", deliveryId)
      .maybeSingle();
    if (error) throw new Error(`delivery read failed: ${error.message}`);
    if (!current) return null;
    const { data } = await db
      .from("integration_deliveries")
      .update({ attempts: current.attempts + 1 })
      .eq("id", deliveryId)
      .eq("attempts", current.attempts)
      .select(
        "id, integration_id, attempts, raw_body, raw_text, request_headers",
      )
      .maybeSingle();
    if (data) return data as DeliveryRow;
  }
  throw new Error("could not increment attempts");
}

async function finish(
  db: ScopedDb,
  deliveryId: string,
  status: DeliveryStatus,
  fields: { reason?: string | null; error?: string | null } = {},
): Promise<void> {
  const { error } = await db
    .from("integration_deliveries")
    .update({
      status,
      status_reason: fields.reason ?? null,
      last_error: fields.error ? fields.error.slice(0, MAX_LAST_ERROR) : null,
      processed_at: new Date().toISOString(),
    })
    .eq("id", deliveryId);
  if (error) throw new Error(`delivery update failed: ${error.message}`);
}

function groupByFingerprint(events: NormalizedError[]): OccurrenceGroup[] {
  const groups = new Map<string, NormalizedError[]>();
  for (const event of events) {
    const list = groups.get(event.fingerprint) ?? [];
    list.push(event);
    groups.set(event.fingerprint, list);
  }
  return [...groups.entries()].map(([fingerprint, list]) => {
    const sorted = [...list].sort(
      (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
    );
    return {
      fingerprint,
      event: sorted[sorted.length - 1]!,
      firstSeenCandidate: sorted[0]!.occurredAt,
      count: list.length,
    };
  });
}

async function orgLocale(db: ScopedDb): Promise<string> {
  const { data } = await db
    .from("organizations")
    .select("default_locale")
    .maybeSingle();
  return data?.default_locale ?? "es";
}

async function dispatch(
  db: ScopedDb,
  deliveryId: string,
  integration: IngestIntegration,
  result: NormalizeResult,
  started: number,
  budgetMs: number,
): Promise<{
  status: DeliveryStatus;
  reason?: string;
  error?: string;
  enrich: string[];
}> {
  if (result.kind === "ignored") {
    return { status: "ignored", reason: result.reason, enrich: [] };
  }
  if (result.kind === "subscription") {
    const outcome = await confirmSnsSubscription(result);
    return outcome.status === "processed"
      ? { status: "processed", reason: outcome.reason, enrich: [] }
      : { status: "failed", error: outcome.error, enrich: [] };
  }
  if (result.kind === "signal") {
    const { data, error } = await db.rpc("apply_error_signal", {
      p_integration_id: integration.id,
      p_delivery_id: deliveryId,
      p_fingerprint: result.fingerprint,
      p_signal: result.signal,
      p_details: JSON.parse(JSON.stringify(result.details)),
    } as never);
    if (error) {
      if (error.code === "P0001" && error.message === "project_archived") {
        throw new IngestError("project_archived", "project archived");
      }
      throw new Error(
        `apply_error_signal failed: ${error.code} ${error.message}`,
      );
    }
    const outcome = (data as { outcome?: string } | null)?.outcome;
    return outcome === "no_linked_ticket"
      ? { status: "ignored", reason: "no_linked_ticket", enrich: [] }
      : { status: "processed", enrich: [] };
  }

  // occurrences (§8.3 step 4)
  const config = readIntegrationConfig(integration.type, integration.config);
  const ignored = new Set(config.ignoreEnvironments);
  const kept = result.events.filter(
    (e) => !(e.environment && ignored.has(e.environment)),
  );
  if (kept.length === 0) {
    const env = result.events[0]?.environment ?? "";
    return { status: "ignored", reason: `environment:${env}`, enrich: [] };
  }
  const groups = groupByFingerprint(kept);
  const locale = await orgLocale(db);
  const enrich: string[] = [];
  let applied = 0;
  for (const group of groups) {
    if (Date.now() - started > budgetMs) {
      throw new IngestError(
        "time_budget_exceeded",
        `${applied}/${groups.length} groups applied`,
      );
    }
    const res = await applyOccurrence(
      {
        db,
        integration,
        config,
        deliveryId,
        locale,
        now: () => new Date(),
      },
      group,
    );
    applied++;
    if (
      res.outcome === "applied" &&
      res.eventId &&
      group.event.enrichmentStatus === "pending"
    ) {
      enrich.push(res.eventId);
    }
  }
  return { status: "processed", enrich };
}

export async function processDelivery(
  db: ScopedDb,
  deliveryId: string,
  opts: { requestId?: string; budgetMs?: number } = {},
): Promise<ProcessOutcome> {
  const started = Date.now();
  const budgetMs = opts.budgetMs ?? INLINE_BUDGET_MS;
  const row = await claimAttempt(db, deliveryId);
  if (!row) {
    log.warn("ingest.delivery_not_found", {
      requestId: opts.requestId,
      deliveryId,
    });
    return { deliveryId, status: "not_found", enrich: [] };
  }
  const fields = {
    requestId: opts.requestId,
    orgId: db.orgId,
    integrationId: row.integration_id,
    deliveryId,
  };

  let integration: IngestIntegration | null = null;
  try {
    integration = await adminBootstrap.getIntegrationForIngest(
      row.integration_id,
    );
    if (!integration || integration.organization_id !== db.orgId) {
      const error = "internal_error:integration_not_found";
      await finish(db, deliveryId, "failed", { error });
      return { deliveryId, status: "failed", error, enrich: [] };
    }
    const adapter: Adapter = ADAPTERS[integration.type];

    let parsed: unknown;
    try {
      parsed = row.raw_body ?? JSON.parse(row.raw_text ?? "");
    } catch (err) {
      throw new IngestError(
        "invalid_json",
        err instanceof Error ? err.message : "invalid json",
      );
    }
    if (!adapter.isControlMessage(parsed) && integration.project_archived) {
      await finish(db, deliveryId, "ignored", { reason: "project_archived" });
      return { deliveryId, status: "ignored", enrich: [], integration };
    }

    let result: NormalizeResult;
    try {
      result = stripNul(
        adapter.normalize(stripNul(parsed), {
          integration,
          headers: (row.request_headers ?? {}) as Record<string, string>,
          now: new Date(),
        }),
      );
    } catch (err) {
      if (err instanceof IngestError) throw err;
      throw new IngestError(
        "normalize_failed",
        err instanceof Error ? err.message : String(err),
      );
    }

    const out = await dispatch(
      db,
      deliveryId,
      integration,
      result,
      started,
      budgetMs,
    );
    await finish(db, deliveryId, out.status, {
      reason: out.reason,
      error: out.error,
    });
    log.info("ingest.processed", {
      ...fields,
      outcome: out.status,
      reason: out.reason,
      durationMs: Date.now() - started,
    });
    return {
      deliveryId,
      status: out.status,
      error: out.error,
      enrich: out.enrich,
      integration,
    };
  } catch (err) {
    if (err instanceof IngestError && err.code === "project_archived") {
      await finish(db, deliveryId, "ignored", { reason: "project_archived" });
      return {
        deliveryId,
        status: "ignored",
        enrich: [],
        integration: integration ?? undefined,
      };
    }
    const code = err instanceof IngestError ? err.code : "internal_error";
    const detail = err instanceof Error ? err.message : String(err);
    const error = sanitizeError(code, detail);
    const transient =
      code === "time_budget_exceeded" || code === "dedup_conflict";
    log[transient ? "warn" : "error"]("ingest.failed", {
      ...fields,
      outcome: code,
      error,
    });
    await finish(db, deliveryId, "failed", { error }).catch((finishErr) =>
      log.error("ingest.finish_failed", { ...fields, error: finishErr }),
    );
    return {
      deliveryId,
      status: "failed",
      error,
      enrich: [],
      integration: integration ?? undefined,
    };
  }
}

/** Schedules Sentry enrichment after the response (§8.1 step 12). */
export function scheduleEnrichment(
  db: ScopedDb,
  outcome: ProcessOutcome,
): void {
  if (outcome.enrich.length === 0 || !outcome.integration) return;
  const integration = outcome.integration;
  after(async () => {
    for (const eventId of outcome.enrich) {
      await enrichSentryEvent(db, eventId, integration).catch((err) =>
        log.warn("ingest.enrichment_error", {
          integrationId: integration.id,
          eventId,
          error: err,
        }),
      );
    }
  });
}

// ---------------------------------------------------------------------------
// handleWebhook (§8.1)
// ---------------------------------------------------------------------------

type InsertRow = {
  integration_id: string;
  delivery_key: string;
  request_headers: Record<string, string>;
  raw_body: unknown;
  raw_text: string | null;
  status?: DeliveryStatus;
  last_error?: string | null;
  processed_at?: string | null;
};

async function insertDelivery(
  db: ScopedDb,
  row: InsertRow,
): Promise<{ id: string | null; error?: DbError; status?: number }> {
  const res = await db
    .from("integration_deliveries")
    .upsert(row as never, {
      onConflict: "integration_id,delivery_key",
      ignoreDuplicates: true,
    })
    .select("id");
  if (res.error) return { id: null, error: res.error, status: res.status };
  return { id: res.data?.[0]?.id ?? null };
}

export async function handleWebhook(
  req: Request,
  integrationId: string,
  adapter: Adapter,
): Promise<NextResponse> {
  const requestId = randomUUID();
  const started = Date.now();
  const fields = { requestId, integrationId };

  // 1. Route params
  if (!UUID.test(integrationId))
    return respond(requestId, 404, { error: "not_found" });

  // 2. Body (size limit)
  const body = await readBodyLimited(req, adapter.maxBodyBytes());
  if (!body.ok) {
    log.warn("ingest.body_too_large", { ...fields, bytes: body.bytes });
    const res = respond(requestId, 413, { error: "payload_too_large" });
    res.headers.set("connection", "close");
    return res;
  }
  const raw = body.body;

  // 3. Integration
  let integration: IngestIntegration | null;
  try {
    integration = await adminBootstrap.getIntegrationForIngest(integrationId);
  } catch (err) {
    log.error("ingest.integration_lookup_failed", { ...fields, error: err });
    return respond(requestId, 503, { error: "unavailable" });
  }
  if (!integration || integration.type !== adapter.type) {
    log.info("ingest.unknown_integration", fields);
    return respond(requestId, 404, { error: "not_found" });
  }
  const orgId = integration.organization_id;

  // 4. Verify before processing (nothing stored on failure)
  let verified: { ok: boolean; reason?: string };
  try {
    verified = await adapter.verify(raw, req.headers, integration);
  } catch (err) {
    verified = {
      ok: false,
      reason: err instanceof Error ? err.message : "error",
    };
  }
  if (!verified.ok) {
    log.warn("ingest.invalid_signature", {
      ...fields,
      orgId,
      reason: verified.reason,
    });
    return respond(requestId, 401, { error: "invalid_signature" });
  }

  // 5. Enabled
  if (!integration.enabled) {
    log.info("ingest.disabled", { ...fields, orgId });
    return respond(requestId, 403, { error: "integration_disabled" });
  }

  const db = scopedDb(orgId);
  const headers = storedHeaders(req.headers);

  // 7. Parse, 8. delivery key
  let parsed: unknown;
  let parseError: string | null = null;
  let schemaIssues: string | null = null;
  try {
    parsed = JSON.parse(raw.toString("utf8"));
  } catch {
    parseError = "invalid_json:body is not valid JSON";
  }
  let key: string | undefined;
  if (!parseError) {
    try {
      const result = adapter.deliveryKey(parsed, req.headers, raw);
      if (result && "key" in result && result.key) key = result.key;
      else if (result && "schemaError" in result) {
        schemaIssues = result.schemaError;
        parseError = sanitizeError("schema_invalid", result.schemaError);
      }
    } catch (err) {
      parseError = sanitizeError(
        "schema_invalid",
        err instanceof Error ? err.message : "delivery key failed",
      );
    }
    if (!key && !parseError) parseError = "schema_invalid:no delivery key";
  }
  if (!key) key = `body:${createHash("sha256").update(raw).digest("hex")}`;

  // 9. Store raw (ING-4) before any processing
  const asText = () => raw.toString("utf8").replaceAll(NUL, "\\u0000");
  const row: InsertRow = {
    integration_id: integration.id,
    delivery_key: key,
    request_headers: headers,
    raw_body: parseError?.startsWith("invalid_json") ? null : parsed,
    raw_text: parseError?.startsWith("invalid_json") ? asText() : null,
    ...(parseError
      ? {
          status: "failed" as const,
          last_error: parseError,
          processed_at: new Date().toISOString(),
        }
      : {}),
  };
  let inserted = await insertDelivery(db, row);
  if (
    inserted.error &&
    ["22P05", "22P02", "22021"].includes(inserted.error.code ?? "")
  ) {
    log.warn("ingest.stored_as_text", {
      ...fields,
      orgId,
      code: inserted.error.code,
    });
    inserted = await insertDelivery(db, {
      ...row,
      raw_body: null,
      raw_text: asText(),
    });
  }
  if (inserted.error) {
    if (isUnavailable(inserted.error, inserted.status)) {
      log.error("ingest.store_unavailable", {
        ...fields,
        orgId,
        code: inserted.error.code,
      });
      return respond(requestId, 503, { error: "unavailable" });
    }
    log.error("ingest.store_failed", {
      ...fields,
      orgId,
      code: inserted.error.code,
    });
    return respond(requestId, 500, { error: "internal_error" });
  }
  if (!inserted.id) {
    log.debug("ingest.duplicate", { ...fields, orgId, deliveryKey: key });
    return respond(requestId, 200, { status: "duplicate" });
  }
  const deliveryId = inserted.id;
  if (parseError) {
    const code = parseError.split(":")[0];
    log.warn("ingest.unparsable", {
      ...fields,
      orgId,
      deliveryId,
      outcome: code,
    });
    return respond(requestId, 200, {
      status: "failed",
      deliveryId,
      error: code,
      ...(schemaIssues ? { errors: schemaIssues.split("; ") } : {}),
    });
  }

  // 10. Archived target (control messages still go through)
  if (!adapter.isControlMessage(parsed) && integration.project_archived) {
    await db
      .from("integration_deliveries")
      .update({
        status: "ignored",
        status_reason: "project_archived",
        processed_at: new Date().toISOString(),
      })
      .eq("id", deliveryId);
    log.info("ingest.project_archived", { ...fields, orgId, deliveryId });
    return respond(requestId, 200, { status: "ignored", deliveryId });
  }

  // 11. Process inline, 12. deferred enrichment
  const outcome = await processDelivery(db, deliveryId, { requestId });
  scheduleEnrichment(db, outcome);
  log.info("ingest.webhook", {
    ...fields,
    orgId,
    deliveryId,
    outcome: outcome.status,
    durationMs: Date.now() - started,
  });

  // 13. Response
  return respond(requestId, 200, {
    status: outcome.status === "not_found" ? "failed" : outcome.status,
    deliveryId,
    ...(outcome.error ? { error: outcome.error.split(":")[0] } : {}),
  });
}
