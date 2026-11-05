import type { SupabaseClient } from "@supabase/supabase-js";
import type { PrincipalKind } from "@/lib/domain/enums";
import type { Database } from "@/lib/supabase/database.types";

/**
 * The minimal database surface the shared services use: table reads/writes
 * through `from` and the §4.8 RPCs through `rpc`. The user SupabaseClient
 * satisfies it directly; FEAT-005's `scopedDb(orgId)` returns the same shape
 * with the organization filter forced. Ticket writes never go through `from`.
 */
export type Db = Pick<SupabaseClient<Database>, "from" | "rpc">;

/**
 * Who is acting and in which org. `actorId` is the principal for
 * service-role callers (MCP token, integration); user calls leave it unset
 * and the DB triggers use auth.uid().
 */
export type ServiceCtx = {
  orgId: string;
  actorId?: string | null;
  actorKind: PrincipalKind;
};
