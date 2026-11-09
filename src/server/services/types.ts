import type { SupabaseClient } from "@supabase/supabase-js";
import type { PrincipalKind } from "@/lib/domain/enums";
import type { Database } from "@/lib/supabase/database.types";

type Client = SupabaseClient<Database>;
type TableName = keyof Database["public"]["Tables"] & string;
type ViewName = keyof Database["public"]["Views"] & string;

// Never called: they exist so the builder types below are exactly what the
// real client returns for a given relation.
/* eslint-disable @typescript-eslint/no-unused-vars */
function tableBuilder<T extends TableName>(client: Client, table: T) {
  return client.from(table);
}
function viewBuilder<T extends ViewName>(client: Client, view: T) {
  return client.from(view);
}
/* eslint-enable @typescript-eslint/no-unused-vars */
export type TableBuilder<T extends TableName> = ReturnType<
  typeof tableBuilder<T>
>;
export type ViewBuilder<T extends ViewName> = ReturnType<typeof viewBuilder<T>>;

/** Relations that service code may only read (ticket writes go through RPCs). */
export type ReadOnlyRelation = "tickets" | "ticket_cards";

/**
 * The database surface the shared services use: table reads/writes through
 * `from` and the §4.8 RPCs through `rpc`. `tickets` and the `ticket_cards`
 * view expose only `select`, because ticket mutations always go through
 * create_ticket / update_ticket / move_ticket / set_ticket_labels. The user
 * SupabaseClient satisfies it directly; `scopedDb(orgId)` (§2.3) returns the
 * same shape with the organization filter forced.
 */
export interface Db {
  from<T extends "tickets">(relation: T): Pick<TableBuilder<T>, "select">;
  from<T extends "ticket_cards">(relation: T): Pick<ViewBuilder<T>, "select">;
  from<T extends Exclude<TableName, "tickets">>(relation: T): TableBuilder<T>;
  rpc: Client["rpc"];
}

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
