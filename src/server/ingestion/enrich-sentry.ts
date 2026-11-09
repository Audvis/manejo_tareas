import "server-only";
import { readIntegrationConfig } from "@/lib/errors/integration-config";
import { stripNul } from "@/lib/errors/sanitize";
import { normalizeSentryEvent } from "@/lib/errors/sentry/normalize";
import type { ScopedDb } from "@/server/db/scoped";
import { env } from "@/server/env";
import { log } from "@/server/log";
import type { IngestIntegration } from "./adapters/types";

// design §8.7 (SEN-6, AC 39): fetch the full latest event of a Sentry issue
// after the response was sent. Failures are recorded on the event and never
// affect the ticket. The base URL comes only from admin config (SEC-7).

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;

class EnrichmentError extends Error {}

async function readCapped(res: Response): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_RESPONSE_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw new EnrichmentError("too_large");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total).toString("utf8");
}

async function fetchLatestEvent(
  url: string,
  token: string,
  fetchImpl: typeof fetch,
): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetchImpl(url, {
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
      redirect: "error",
      signal: AbortSignal.timeout(env.SENTRY_FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    throw new EnrichmentError(
      name === "TimeoutError" || name === "AbortError" ? "timeout" : "network",
    );
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    throw new EnrichmentError(`http_${res.status}`);
  }
  const declared = Number(res.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) {
    await res.body?.cancel().catch(() => undefined);
    throw new EnrichmentError("too_large");
  }
  let text: string;
  try {
    text = await readCapped(res);
  } catch (err) {
    if (err instanceof EnrichmentError) throw err;
    const name = err instanceof Error ? err.name : "";
    throw new EnrichmentError(name === "TimeoutError" ? "timeout" : "network");
  }
  try {
    const json = JSON.parse(text) as unknown;
    if (!json || typeof json !== "object" || Array.isArray(json)) {
      throw new Error("not an object");
    }
    return json as Record<string, unknown>;
  } catch {
    throw new EnrichmentError("invalid_json");
  }
}

export async function enrichSentryEvent(
  db: ScopedDb,
  eventId: string,
  integration: IngestIntegration,
  deps: { fetch: typeof fetch } = { fetch: (...a) => fetch(...a) },
): Promise<"done" | "failed" | "skipped"> {
  const { data: event, error } = await db
    .from("error_events")
    .select("id, group_id, enrichment_status")
    .eq("id", eventId)
    .maybeSingle();
  if (error || !event || event.enrichment_status !== "pending")
    return "skipped";
  const { data: group } = await db
    .from("error_groups")
    .select("external_id")
    .eq("id", event.group_id)
    .maybeSingle();

  const config = readIntegrationConfig("sentry", integration.config);
  const issueId = group?.external_id;
  const fail = async (code: string) => {
    await db
      .from("error_events")
      .update({ enrichment_status: "failed", enrichment_error: code })
      .eq("id", eventId);
    log.warn("ingest.enrichment_failed", {
      integrationId: integration.id,
      eventId,
      outcome: code,
    });
    return "failed" as const;
  };
  if (!issueId || !config.sentryOrgSlug || !integration.api_token) {
    return fail("http_401");
  }

  const base = config.sentryBaseUrl.replace(/\/+$/, "");
  const url = `${base}/api/0/organizations/${encodeURIComponent(config.sentryOrgSlug)}/issues/${encodeURIComponent(issueId)}/events/latest/`;
  let raw: Record<string, unknown>;
  try {
    raw = await fetchLatestEvent(url, integration.api_token, deps.fetch);
  } catch (err) {
    return fail(err instanceof EnrichmentError ? err.message : "network");
  }

  const normalized = stripNul(
    normalizeSentryEvent(raw, {
      sentryBaseUrl: config.sentryBaseUrl,
      sentryOrgSlug: config.sentryOrgSlug,
      enrichmentEnabled: false,
    }),
  );
  const { error: updateError } = await db
    .from("error_events")
    .update({
      message: normalized.message,
      error_type: normalized.errorType ?? null,
      level: normalized.level,
      environment: normalized.environment ?? null,
      release: normalized.release ?? null,
      platform: normalized.platform ?? null,
      server_name: normalized.serverName ?? null,
      stack_frames: normalized.stackFrames as never,
      stack_raw: normalized.stackRaw ?? null,
      breadcrumbs: normalized.breadcrumbs as never,
      tags: normalized.tags,
      contexts: normalized.contexts as never,
      request: (normalized.request ?? null) as never,
      user_context: (normalized.user ?? null) as never,
      extra: normalized.extra as never,
      enriched_raw: stripNul(raw) as never,
      enrichment_status: "done",
      enrichment_error: null,
    })
    .eq("id", eventId);
  if (updateError) return fail("invalid_json");
  log.info("ingest.enrichment_done", {
    integrationId: integration.id,
    eventId,
  });
  return "done";
}
