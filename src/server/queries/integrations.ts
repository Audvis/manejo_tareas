import "server-only";
import type {
  DeliveryStatus,
  IntegrationType,
  TicketPriority,
} from "@/lib/domain/enums";
import {
  readIntegrationConfig,
  type IntegrationConfig,
} from "@/lib/errors/integration-config";
import { createClient } from "@/lib/supabase/server";
import { toAppError } from "@/server/db/errors";

// Integrations settings reads (user client, RLS: org members). Secrets live
// in integration_secrets, which users can never read (§4.5).

export type IntegrationSummary = {
  id: string;
  type: IntegrationType;
  name: string;
  enabled: boolean;
  projectId: string;
  projectKey: string | null;
  projectName: string | null;
  projectArchived: boolean;
  createdAt: string;
};

export type IntegrationDetail = IntegrationSummary & {
  defaultPriority: TicketPriority;
  defaultAssigneeId: string | null;
  config: IntegrationConfig;
};

export type DeliveryView = {
  id: string;
  deliveryKey: string;
  receivedAt: string;
  status: DeliveryStatus;
  statusReason: string | null;
  lastError: string | null;
  attempts: number;
  processedAt: string | null;
};

const COLUMNS =
  "id, type, name, enabled, project_id, created_at, default_priority, default_assignee_id, config, project:projects!integrations_organization_id_project_id_fkey(key, name, archived_at)";

type Row = {
  id: string;
  type: IntegrationType;
  name: string;
  enabled: boolean;
  project_id: string;
  created_at: string;
  default_priority: TicketPriority;
  default_assignee_id: string | null;
  config: unknown;
  project: { key: string; name: string; archived_at: string | null } | null;
};

function toSummary(row: Row): IntegrationSummary {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    enabled: row.enabled,
    projectId: row.project_id,
    projectKey: row.project?.key ?? null,
    projectName: row.project?.name ?? null,
    projectArchived: Boolean(row.project?.archived_at),
    createdAt: row.created_at,
  };
}

export async function listIntegrations(
  orgId: string,
): Promise<IntegrationSummary[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("integrations")
    .select(COLUMNS)
    .eq("organization_id", orgId)
    .is("deleted_at", null)
    .order("created_at", { ascending: true });
  if (error) throw toAppError(error);
  return ((data ?? []) as unknown as Row[]).map(toSummary);
}

export async function getIntegration(
  orgId: string,
  integrationId: string,
): Promise<IntegrationDetail | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("integrations")
    .select(COLUMNS)
    .eq("organization_id", orgId)
    .eq("id", integrationId)
    .is("deleted_at", null)
    .maybeSingle();
  if (error) throw toAppError(error);
  if (!data) return null;
  const row = data as unknown as Row;
  return {
    ...toSummary(row),
    defaultPriority: row.default_priority,
    defaultAssigneeId: row.default_assignee_id,
    config: readIntegrationConfig(row.type, row.config),
  };
}

export async function listDeliveries(
  orgId: string,
  integrationId: string,
  limit = 50,
): Promise<DeliveryView[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("integration_deliveries")
    .select(
      "id, delivery_key, received_at, status, status_reason, last_error, attempts, processed_at",
    )
    .eq("organization_id", orgId)
    .eq("integration_id", integrationId)
    .order("received_at", { ascending: false })
    .limit(limit);
  if (error) throw toAppError(error);
  return (data ?? []).map((d) => ({
    id: d.id,
    deliveryKey: d.delivery_key,
    receivedAt: d.received_at,
    status: d.status,
    statusReason: d.status_reason,
    lastError: d.last_error,
    attempts: d.attempts,
    processedAt: d.processed_at,
  }));
}
