import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { byteaHex } from "@/lib/crypto/tokens";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import {
  MAX_AUTO_ATTEMPTS,
  STRANDED_AFTER_MS,
} from "@/server/ingestion/constants";

// design §2.3: the few service-role operations that run before the org is
// known (or across orgs). Each returns plain data, never a client or
// builder; callers switch to scopedDb(orgId) as soon as the org is known.

type Client = SupabaseClient<Database>;

let adminClient: Client | undefined;
function getAdminClient(): Client {
  adminClient ??= createAdminClient();
  return adminClient;
}

const MAX_ATTEMPTS = MAX_AUTO_ATTEMPTS;
const DUE_LIMIT = 50;
const TRANSIENT_ERRORS = [
  "time_budget_exceeded",
  "dedup_conflict",
  "subscribe_failed",
];

export type ApiTokenLookup = {
  id: string;
  organizationId: string;
  name: string;
  expiresAt: string | null;
  revokedAt: string | null;
};

export type IngestIntegration =
  Database["public"]["Functions"]["get_integration_for_ingest"]["Returns"][number];

export type DueWork = {
  deliveries: { id: string; organizationId: string }[];
  enrichments: { eventId: string; organizationId: string }[];
};

export type StrandedDelivery = {
  id: string;
  organizationId: string;
  integrationId: string;
};

function fail(op: string, error: { code?: string; message?: string }): never {
  throw new Error(`${op} failed: ${error.code ?? ""} ${error.message ?? ""}`);
}

async function findApiTokenByHash(
  hash: Buffer,
): Promise<ApiTokenLookup | null> {
  const { data, error } = await getAdminClient()
    .from("api_tokens")
    .select("id, organization_id, name, expires_at, revoked_at")
    .eq("token_hash", byteaHex(hash))
    .maybeSingle();
  if (error) fail("findApiTokenByHash", error);
  if (!data) return null;
  return {
    id: data.id,
    organizationId: data.organization_id,
    name: data.name,
    expiresAt: data.expires_at,
    revokedAt: data.revoked_at,
  };
}

async function touchApiToken(tokenId: string): Promise<void> {
  const { error } = await getAdminClient().rpc("touch_api_token", {
    p_token_id: tokenId,
  });
  if (error) fail("touchApiToken", error);
}

async function getIntegrationForIngest(
  integrationId: string,
): Promise<IngestIntegration | null> {
  const { data, error } = await getAdminClient().rpc(
    "get_integration_for_ingest",
    { p_integration_id: integrationId },
  );
  if (error) fail("getIntegrationForIngest", error);
  return data?.[0] ?? null;
}

async function listDueWork(now: Date): Promise<DueWork> {
  const db = getAdminClient();
  const strandedBefore = new Date(
    now.getTime() - STRANDED_AFTER_MS,
  ).toISOString();
  const transient = TRANSIENT_ERRORS.map((c) => `last_error.like.${c}*`).join(
    ",",
  );
  const [deliveries, enrichments] = await Promise.all([
    db
      .from("integration_deliveries")
      .select("id, organization_id")
      .lt("attempts", MAX_ATTEMPTS)
      .or(
        `and(status.eq.pending,received_at.lt."${strandedBefore}"),and(status.eq.failed,or(${transient}))`,
      )
      .order("received_at")
      .limit(DUE_LIMIT),
    db
      .from("error_events")
      .select("id, organization_id")
      .eq("enrichment_status", "pending")
      .lt("created_at", strandedBefore)
      .order("created_at")
      .limit(DUE_LIMIT),
  ]);
  if (deliveries.error) fail("listDueWork", deliveries.error);
  if (enrichments.error) fail("listDueWork", enrichments.error);
  return {
    deliveries: (deliveries.data ?? []).map((d) => ({
      id: d.id,
      organizationId: d.organization_id,
    })),
    enrichments: (enrichments.data ?? []).map((e) => ({
      eventId: e.id,
      organizationId: e.organization_id,
    })),
  };
}

async function failStrandedDeliveries(now: Date): Promise<StrandedDelivery[]> {
  const strandedBefore = new Date(
    now.getTime() - STRANDED_AFTER_MS,
  ).toISOString();
  const { data, error } = await getAdminClient()
    .from("integration_deliveries")
    .update({
      status: "failed",
      last_error: "internal_error:stranded",
      processed_at: now.toISOString(),
    })
    .eq("status", "pending")
    .lt("received_at", strandedBefore)
    .gte("attempts", MAX_ATTEMPTS)
    .select("id, organization_id, integration_id");
  if (error) fail("failStrandedDeliveries", error);
  return (data ?? []).map((d) => ({
    id: d.id,
    organizationId: d.organization_id,
    integrationId: d.integration_id,
  }));
}

/**
 * Mirrors ORG_CREATION_ENABLED and NEXT_PUBLIC_ATTACHMENT_MAX_MB into the DB
 * (review fix #2/#6): create_organization is closed until this runs with
 * `true`, and the attachments bucket limit follows the app limit.
 */
async function syncAppSettings(settings: {
  orgCreationEnabled: boolean;
  attachmentMaxBytes: number;
}): Promise<void> {
  const { error } = await getAdminClient().rpc("sync_app_settings", {
    p_org_creation_enabled: settings.orgCreationEnabled,
    p_attachment_max_bytes: settings.attachmentMaxBytes,
  });
  if (error) fail("syncAppSettings", error);
}

export const adminBootstrap = {
  syncAppSettings,
  findApiTokenByHash,
  touchApiToken,
  getIntegrationForIngest,
  listDueWork,
  failStrandedDeliveries,
};
