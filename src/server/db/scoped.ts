import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/database.types";
import type { Db } from "@/server/services/types";

// design §2.3 (MT-6): the org-scoped wrapper over the service-role client
// used by MCP and ingestion code. Every read, update and delete is filtered
// to the org, every insert/upsert has its organization_id forced, and every
// RPC receives p_org_id. Only the tables below are reachable.

type Client = SupabaseClient<Database>;

export const ORG_SCOPED_TABLES = [
  "organizations",
  "organization_members",
  "projects",
  "project_statuses",
  "tickets",
  "ticket_cards",
  "labels",
  "ticket_labels",
  "comments",
  "attachments",
  "activity",
  "api_tokens",
  "integrations",
  "integration_deliveries",
  "error_groups",
  "error_events",
] as const;
export type OrgScopedTable = (typeof ORG_SCOPED_TABLES)[number];

const ALLOWED = new Set<string>(ORG_SCOPED_TABLES);
const READ_ONLY = new Set<string>(["tickets", "ticket_cards"]);

/** Same surface as `Db` (so the shared services accept it), bound to one org. */
export type ScopedDb = Db & { readonly orgId: string };

let adminClient: Client | undefined;

function getAdminClient(): Client {
  adminClient ??= createAdminClient();
  return adminClient;
}

type Row = Record<string, unknown>;
type AnyBuilder = {
  select: (...args: unknown[]) => { eq: (c: string, v: string) => unknown };
  update: (...args: unknown[]) => { eq: (c: string, v: string) => unknown };
  delete: (...args: unknown[]) => { eq: (c: string, v: string) => unknown };
  insert: (values: Row | Row[], ...rest: unknown[]) => unknown;
  upsert: (values: Row | Row[], ...rest: unknown[]) => unknown;
};

export function scopedDb(
  orgId: string,
  opts: { client?: Client } = {},
): ScopedDb {
  const client = opts.client ?? getAdminClient();

  function from(table: string) {
    if (!ALLOWED.has(table)) throw new Error("scoped_table_not_allowed");
    const column = table === "organizations" ? "id" : "organization_id";
    const base = () => client.from(table as never) as unknown as AnyBuilder;
    const forceOrg = (values: Row | Row[]) => {
      if (table === "organizations") {
        throw new Error("scoped_write_not_allowed");
      }
      const force = (row: Row) => ({ ...row, organization_id: orgId });
      return Array.isArray(values) ? values.map(force) : force(values);
    };

    const select = (...args: unknown[]) =>
      base()
        .select(...args)
        .eq(column, orgId);
    if (READ_ONLY.has(table)) return { select };
    return {
      select,
      update: (...args: unknown[]) =>
        base()
          .update(...args)
          .eq(column, orgId),
      delete: (...args: unknown[]) =>
        base()
          .delete(...args)
          .eq(column, orgId),
      insert: (values: Row | Row[], ...rest: unknown[]) =>
        base().insert(forceOrg(values), ...rest),
      upsert: (values: Row | Row[], ...rest: unknown[]) =>
        base().upsert(forceOrg(values), ...rest),
    };
  }

  const rpc = (fn: string, args?: Row, options?: Row) =>
    client.rpc(
      fn as never,
      { ...(args ?? {}), p_org_id: orgId } as never,
      options as never,
    );

  return { orgId, from, rpc } as unknown as ScopedDb;
}
