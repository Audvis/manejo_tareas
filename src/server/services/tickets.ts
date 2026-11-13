import "server-only";
import type {
  TicketPriority,
  TicketSource,
  TicketType,
} from "@/lib/domain/enums";
import type { TicketPatch } from "@/lib/domain/schemas";
import { canHaveSubtasks, openSubtasksWarning } from "@/lib/domain/subtasks";
import type { Database, Json } from "@/lib/supabase/database.types";
import { AppError, toAppError } from "@/server/db/errors";
import { nextRank } from "./rank";
import type { Db, ServiceCtx } from "./types";

// Ticket writes always go through the §4.8 RPCs, never `from("tickets")`
// insert/update, so the same code works with scopedDb (FEAT-005).

export type TicketRow =
  Database["public"]["Functions"]["create_ticket"]["Returns"];

type Fn<N extends keyof Database["public"]["Functions"]> =
  Database["public"]["Functions"][N]["Args"];

/**
 * The generated RPC arg types mark every parameter as non-null, but the SQL
 * functions accept null for optional values. This keeps the call sites honest
 * about which values may be null.
 */
function rpcArgs<N extends keyof Database["public"]["Functions"]>(args: {
  [K in keyof Fn<N>]: Fn<N>[K] | null;
}): Fn<N> {
  return args as Fn<N>;
}

export type CreateTicketInput = {
  projectId: string;
  type: TicketType;
  title: string;
  description?: string | null;
  priority: TicketPriority;
  assigneeId?: string | null;
  parentId?: string | null;
  dueDate?: string | null;
  labels?: string[];
  source?: TicketSource;
  statusKey?: string | null;
};

async function initialStatusId(db: Db, projectId: string): Promise<string> {
  const { data, error } = await db
    .from("project_statuses")
    .select("id")
    .eq("project_id", projectId)
    .eq("is_initial", true)
    .maybeSingle();
  if (error) throw toAppError(error);
  if (!data) throw new AppError("project_not_found");
  return data.id;
}

async function statusIdByKey(
  db: Db,
  projectId: string,
  key: string,
): Promise<string> {
  const { data, error } = await db
    .from("project_statuses")
    .select("id")
    .eq("project_id", projectId)
    .eq("key", key)
    .maybeSingle();
  if (error) throw toAppError(error);
  if (!data) throw new AppError("status_not_in_project");
  return data.id;
}

export async function createTicket(
  db: Db,
  ctx: ServiceCtx,
  input: CreateTicketInput,
): Promise<TicketRow> {
  const statusId = input.statusKey
    ? await statusIdByKey(db, input.projectId, input.statusKey)
    : await initialStatusId(db, input.projectId);
  const rank = await nextRank(db, input.projectId, statusId);

  const { data, error } = await db.rpc(
    "create_ticket",
    rpcArgs<"create_ticket">({
      p_org_id: ctx.orgId,
      p_project_id: input.projectId,
      p_type: input.type,
      p_title: input.title.trim(),
      p_description: input.description?.trim() ? input.description : null,
      p_priority: input.priority,
      p_assignee_id: input.assigneeId ?? null,
      p_parent_id: input.parentId ?? null,
      p_due_date: input.dueDate ?? null,
      p_labels: input.labels ?? [],
      p_rank: rank,
      p_source: input.source ?? "manual",
      p_actor_id: ctx.actorId ?? null,
      p_status_key: input.statusKey ?? null,
    }),
  );
  if (error) throw toAppError(error);
  if (!data) throw new AppError("internal_error");
  return data as TicketRow;
}

/** Single-field patch through update_ticket (inline edits, MCP update_ticket). */
export async function updateTicket(
  db: Db,
  ctx: ServiceCtx,
  ticketId: string,
  patch: TicketPatch,
): Promise<TicketRow> {
  let value: Json = patch.value;
  if (patch.field === "title") value = patch.value.trim();
  if (patch.field === "description" && !patch.value?.trim()) value = null;

  const { data, error } = await db.rpc(
    "update_ticket",
    rpcArgs<"update_ticket">({
      p_org_id: ctx.orgId,
      p_ticket_id: ticketId,
      p_patch: { [patch.field]: value },
      p_actor_id: ctx.actorId ?? null,
    }),
  );
  if (error) throw toAppError(error);
  if (!data) throw new AppError("internal_error");
  return data as TicketRow;
}

/** update_ticket's allowed patch keys (§4.8); a null value clears the field. */
export type TicketFieldsPatch = Partial<{
  title: string;
  description: string | null;
  priority: TicketPriority;
  type: TicketType;
  assignee_id: string | null;
  parent_id: string | null;
  due_date: string | null;
}>;

/** Multi-field patch in one update_ticket call (MCP update_ticket). */
export async function updateTicketFields(
  db: Db,
  ctx: ServiceCtx,
  ticketId: string,
  patch: TicketFieldsPatch,
): Promise<TicketRow> {
  const { data, error } = await db.rpc(
    "update_ticket",
    rpcArgs<"update_ticket">({
      p_org_id: ctx.orgId,
      p_ticket_id: ticketId,
      p_patch: patch as Json,
      p_actor_id: ctx.actorId ?? null,
    }),
  );
  if (error) throw toAppError(error);
  if (!data) throw new AppError("internal_error");
  return data as TicketRow;
}

/**
 * Status change through move_ticket. A null rank puts the ticket at the
 * bottom of the target column (MCP transition_ticket, ingestion reopen).
 */
export async function moveTicket(
  db: Db,
  ctx: ServiceCtx,
  ticketId: string,
  statusKey: string,
  rank: string | null,
): Promise<TicketRow> {
  const { data, error } = await db.rpc(
    "move_ticket",
    rpcArgs<"move_ticket">({
      p_org_id: ctx.orgId,
      p_ticket_id: ticketId,
      p_status_key: statusKey,
      p_rank: rank,
      p_actor_id: ctx.actorId ?? null,
    }),
  );
  if (error) throw toAppError(error);
  if (!data) throw new AppError("internal_error");
  return data as TicketRow;
}

/** Subtasks of `ticketId` outside a done-category status. */
export async function countOpenSubtasks(
  db: Db,
  ctx: ServiceCtx,
  ticketId: string,
): Promise<number> {
  const { count, error } = await db
    .from("tickets")
    .select("id", { count: "exact", head: true })
    .eq("organization_id", ctx.orgId)
    .eq("parent_id", ticketId)
    .eq("type", "subtask")
    .neq("status_category", "done");
  if (error) throw toAppError(error);
  return count ?? 0;
}

/**
 * Open subtasks to warn about after a status change (0 unless the ticket is
 * now in a done-category status). Closing a parent is never blocked.
 */
export async function closeWarning(
  db: Db,
  ctx: ServiceCtx,
  ticket: Pick<TicketRow, "id" | "type" | "status_category">,
): Promise<number> {
  if (ticket.status_category !== "done" || !canHaveSubtasks(ticket.type)) {
    return 0;
  }
  return openSubtasksWarning(
    ticket.status_category,
    await countOpenSubtasks(db, ctx, ticket.id),
  );
}

/** Drop target of a board move: the ticket's project and the status id. */
export async function resolveMoveTarget(
  db: Db,
  ctx: ServiceCtx,
  ticketId: string,
  statusKey: string,
): Promise<{ projectId: string; statusId: string }> {
  const { data: ticket, error } = await db
    .from("tickets")
    .select("project_id")
    .eq("organization_id", ctx.orgId)
    .eq("id", ticketId)
    .maybeSingle();
  if (error) throw toAppError(error);
  if (!ticket) throw new AppError("not_found");
  const statusId = await statusIdByKey(db, ticket.project_id, statusKey);
  return { projectId: ticket.project_id, statusId };
}

export async function setTicketLabels(
  db: Db,
  ctx: ServiceCtx,
  ticketId: string,
  labels: string[],
): Promise<void> {
  const { error } = await db.rpc(
    "set_ticket_labels",
    rpcArgs<"set_ticket_labels">({
      p_org_id: ctx.orgId,
      p_ticket_id: ticketId,
      p_label_names: labels,
      p_actor_id: ctx.actorId ?? null,
    }),
  );
  if (error) throw toAppError(error);
}
