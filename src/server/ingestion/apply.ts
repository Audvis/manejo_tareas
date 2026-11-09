import "server-only";
import type { StatusCategory } from "@/lib/domain/enums";
import { decideDedupAction, type GroupState } from "@/lib/errors/dedup";
import type { IntegrationConfig } from "@/lib/errors/integration-config";
import type { NormalizedError } from "@/lib/errors/normalized";
import { mapPriority } from "@/lib/errors/priority";
import type { ScopedDb } from "@/server/db/scoped";
import { nextRank } from "@/server/services/rank";
import { IngestError, type IngestIntegration } from "./adapters/types";
import { describeTicket } from "./describe";

// design §8.4 (ING-9, QUAL-4): read the group, decide with the pure
// decideDedupAction, apply atomically through apply_error_occurrence, and
// re-read + re-decide on a CAS conflict (max 3 attempts).

const MAX_ATTEMPTS = 3;
const CONFLICT_CODES = new Set(["40P01", "40001"]);

export type OccurrenceGroup = {
  fingerprint: string;
  /** The latest event of the group in this delivery (the snapshot). */
  event: NormalizedError;
  /** Earliest occurrence in this delivery. */
  firstSeenCandidate: Date;
  count: number;
};

export type ApplyContext = {
  db: ScopedDb;
  integration: IngestIntegration;
  config: IntegrationConfig;
  deliveryId: string;
  locale: string;
  now: () => Date;
};

export type ApplyResult = {
  outcome: "applied" | "duplicate";
  action?: string;
  ticketId?: string;
  eventId?: string;
};

type RpcOutcome = {
  outcome: "applied" | "duplicate" | "conflict";
  action?: string;
  ticketId?: string;
  eventId?: string;
};

async function readState(
  ctx: ApplyContext,
  fingerprint: string,
): Promise<{ groupId: string | null; state: GroupState }> {
  const { data: group, error } = await ctx.db
    .from("error_groups")
    .select(
      "id, version, ticket_id, last_comment_at, count_at_last_comment, occurrence_count",
    )
    .eq("integration_id", ctx.integration.id)
    .eq("fingerprint", fingerprint)
    .maybeSingle();
  if (error) throw new Error(`error_groups read failed: ${error.message}`);
  if (!group) return { groupId: null, state: null };

  let ticket: { id: string; statusCategory: StatusCategory } | null = null;
  if (group.ticket_id) {
    const { data, error: ticketError } = await ctx.db
      .from("tickets")
      .select("id, status_category")
      .eq("id", group.ticket_id)
      .maybeSingle();
    if (ticketError)
      throw new Error(`tickets read failed: ${ticketError.message}`);
    if (data) ticket = { id: data.id, statusCategory: data.status_category };
  }
  return {
    groupId: group.id,
    state: {
      version: group.version,
      ticket,
      lastCommentAt: group.last_comment_at
        ? new Date(group.last_comment_at)
        : null,
      countAtLastComment: Number(group.count_at_last_comment),
      occurrenceCount: Number(group.occurrence_count),
    },
  };
}

async function initialStatusId(ctx: ApplyContext): Promise<string> {
  const { data, error } = await ctx.db
    .from("project_statuses")
    .select("id")
    .eq("project_id", ctx.integration.project_id)
    .eq("is_initial", true)
    .maybeSingle();
  if (error || !data) throw new Error("initial status not found");
  return data.id;
}

async function ticketPayload(ctx: ApplyContext, group: OccurrenceGroup) {
  const statusId = await initialStatusId(ctx);
  const event = group.event;
  return {
    title: event.title,
    description: describeTicket(
      { ...event, firstSeenCandidate: group.firstSeenCandidate },
      ctx.integration,
      ctx.locale,
      group.count,
    ),
    priority: mapPriority(
      event.level,
      event.environment,
      ctx.config.priorityRules,
      ctx.integration.default_priority,
    ),
    assignee: ctx.integration.default_assignee_id,
    labels: ctx.config.ticketLabels,
    rank: await nextRank(ctx.db, ctx.integration.project_id, statusId),
    source: event.source,
  };
}

export async function applyOccurrence(
  ctx: ApplyContext,
  group: OccurrenceGroup,
): Promise<ApplyResult> {
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    const { groupId, state } = await readState(ctx, group.fingerprint);
    const action = decideDedupAction(
      state,
      ctx.now(),
      ctx.config.occurrenceCommentWindowMinutes,
      group.count,
    );
    const creates =
      action.kind === "create_group_and_ticket" ||
      action.kind === "create_ticket_for_existing_group";

    const { data, error } = await ctx.db.rpc("apply_error_occurrence", {
      p_integration_id: ctx.integration.id,
      p_delivery_id: ctx.deliveryId,
      p_fingerprint: group.fingerprint,
      p_group_id: groupId as string,
      p_expected_version: (state?.version ?? null) as number,
      p_expected_ticket_id: (creates
        ? null
        : (state?.ticket?.id ?? null)) as string,
      p_action: action.kind,
      p_comment: action.kind === "increment" ? action.comment : false,
      p_count: group.count,
      p_event: JSON.parse(
        JSON.stringify({
          ...group.event,
          firstSeenCandidate: group.firstSeenCandidate,
        }),
      ),
      p_ticket: creates
        ? JSON.parse(JSON.stringify(await ticketPayload(ctx, group)))
        : {},
    } as never);

    if (error) {
      if (error.code && CONFLICT_CODES.has(error.code)) continue;
      if (error.code === "P0001" && error.message === "project_archived") {
        throw new IngestError("project_archived", "project archived");
      }
      throw new Error(
        `apply_error_occurrence failed: ${error.code ?? ""} ${error.message}`,
      );
    }
    const result = data as unknown as RpcOutcome;
    if (result.outcome === "conflict") continue;
    return {
      outcome: result.outcome,
      action: result.action,
      ticketId: result.ticketId,
      eventId: result.eventId,
    };
  }
  throw new IngestError(
    "dedup_conflict",
    `conflict after ${MAX_ATTEMPTS} attempts for ${group.fingerprint}`,
  );
}
