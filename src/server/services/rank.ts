import "server-only";
import { generateKeyBetween } from "fractional-indexing";
import { planDropRank, rebalanceKeys } from "@/lib/domain/rank";
import { toAppError } from "@/server/db/errors";
import { log } from "@/server/log";
import type { Db, ServiceCtx } from "./types";

// design §4.8: server-side rank computation. The client never generates keys.

const MAX_RANK_LENGTH = 64;

/** A rank below every card of the column (bottom of the column). */
export async function nextRank(
  db: Db,
  projectId: string,
  statusId: string,
): Promise<string> {
  const { data, error } = await db
    .from("tickets")
    .select("rank")
    .eq("project_id", projectId)
    .eq("status_id", statusId)
    .order("rank", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw toAppError(error);
  return generateKeyBetween(data?.rank ?? null, null);
}

export type DropTarget = {
  ticketId: string;
  projectId: string;
  statusId: string;
  afterId: string | null;
  beforeId: string | null;
};

async function neighborRank(
  db: Db,
  target: DropTarget,
  id: string | null,
): Promise<string | null> {
  if (!id || id === target.ticketId) return null;
  const { data, error } = await db
    .from("tickets")
    .select("rank")
    .eq("id", id)
    .eq("project_id", target.projectId)
    .eq("status_id", target.statusId)
    .maybeSingle();
  if (error) throw toAppError(error);
  return data?.rank ?? null;
}

async function rebalanceColumn(
  db: Db,
  ctx: ServiceCtx,
  target: DropTarget,
): Promise<{ id: string; rank: string }[]> {
  const { data, error } = await db
    .from("tickets")
    .select("id, rank, created_at")
    .eq("project_id", target.projectId)
    .eq("status_id", target.statusId)
    .neq("id", target.ticketId)
    .order("rank")
    .order("created_at")
    .order("id");
  if (error) throw toAppError(error);
  const rows = data ?? [];
  const keys = rebalanceKeys(rows.length);
  const { error: rpcError } = await db.rpc("set_column_ranks", {
    p_org_id: ctx.orgId,
    p_status_id: target.statusId,
    p_ticket_ids: rows.map((r) => r.id),
    p_ranks: keys,
  });
  if (rpcError) throw toAppError(rpcError);
  log.info("rank.rebalance", {
    orgId: ctx.orgId,
    projectId: target.projectId,
    statusId: target.statusId,
    n: rows.length,
  });
  return rows.map((r, i) => ({ id: r.id, rank: keys[i]! }));
}

/**
 * Rank for a card dropped between `afterId` and `beforeId` (§4.8 steps 1–5).
 * Ties and inverted neighbors rebalance the column once; long keys too.
 */
export async function resolveDropRank(
  db: Db,
  ctx: ServiceCtx,
  target: DropTarget,
): Promise<string> {
  let after = await neighborRank(db, target, target.afterId);
  let before = await neighborRank(db, target, target.beforeId);
  if (after === null && before === null) {
    return nextRank(db, target.projectId, target.statusId);
  }

  let plan = planDropRank(after, before);
  if ("rank" in plan && plan.rank.length <= MAX_RANK_LENGTH) return plan.rank;

  const column = await rebalanceColumn(db, ctx, target);
  after = await neighborRank(db, target, target.afterId);
  before = await neighborRank(db, target, target.beforeId);
  plan = planDropRank(after, before);
  if ("rank" in plan) return plan.rank;

  // Stale client order: place right after `afterId`.
  const index = column.findIndex((r) => r.rank === after);
  const successor = index >= 0 ? (column[index + 1]?.rank ?? null) : null;
  return generateKeyBetween(after, successor);
}
