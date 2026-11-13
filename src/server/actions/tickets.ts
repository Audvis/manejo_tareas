"use server";

import {
  createTicketSchema,
  errorEventRefSchema,
  moveTicketSchema,
  searchParentsSchema,
  ticketRefSchema,
  updateTicketSchema,
} from "@/lib/domain/schemas";
import { RAW_DISPLAY_LIMIT } from "@/lib/errors/event-view";
import { createClient } from "@/lib/supabase/server";
import { requireActionUser, requireOrgRole } from "@/server/auth/require";
import { AppError, toAppError } from "@/server/db/errors";
import { log } from "@/server/log";
import { loadErrorEvent } from "@/server/queries/errors";
import { searchSubtaskParents } from "@/server/queries/tickets";
import { resolveDropRank } from "@/server/services/rank";
import {
  closeWarning,
  createTicket as createTicketService,
  moveTicket as moveTicketService,
  resolveMoveTarget,
  updateTicket as updateTicketService,
} from "@/server/services/tickets";
import { withAction } from "./_with-action";

// design §4.8 / TKT-1…11: ticket writes through the RPCs with the user client.

const userCtx = (orgId: string) => ({ orgId, actorKind: "user" as const });

export const createTicket = withAction(
  "createTicket",
  createTicketSchema,
  async (input) => {
    await requireActionUser();
    const supabase = await createClient();
    const ticket = await createTicketService(supabase, userCtx(input.orgId), {
      projectId: input.projectId,
      type: input.type,
      title: input.title,
      description: input.description,
      priority: input.priority,
      assigneeId: input.assigneeId,
      parentId: input.parentId,
      dueDate: input.dueDate,
      labels: input.labels,
    });
    return { key: ticket.key };
  },
);

export const updateTicket = withAction(
  "updateTicket",
  updateTicketSchema,
  async (input) => {
    await requireActionUser();
    const supabase = await createClient();
    const ticket = await updateTicketService(
      supabase,
      userCtx(input.orgId),
      input.ticketId,
      input.patch,
    );
    return { key: ticket.key, updatedAt: ticket.updated_at };
  },
);

/**
 * design §10 board drop: the server computes the rank between the two
 * neighbors (rebalancing ties) and moves the ticket with move_ticket.
 */
export const moveTicket = withAction(
  "moveTicket",
  moveTicketSchema,
  async (input) => {
    await requireActionUser();
    const supabase = await createClient();
    const ctx = userCtx(input.orgId);
    const { projectId, statusId, previousCategory } = await resolveMoveTarget(
      supabase,
      ctx,
      input.ticketId,
      input.statusKey,
    );
    const rank = await resolveDropRank(supabase, ctx, {
      ticketId: input.ticketId,
      projectId,
      statusId,
      afterId: input.afterId,
      beforeId: input.beforeId,
    });
    const ticket = await moveTicketService(
      supabase,
      ctx,
      input.ticketId,
      input.statusKey,
      rank,
    );
    // Closing a parent with open subtasks is allowed; the UI warns, but only
    // when this move closed it (not on a reorder within Done).
    const openSubtasks = await closeWarning(
      supabase,
      ctx,
      ticket,
      previousCategory,
    );
    return { rank: ticket.rank, openSubtasks };
  },
);

/**
 * Subtask parent picker search: bug/task/story tickets of the project of any
 * age (the preloaded options only hold the newest ones). RLS scopes the read.
 */
export const searchParentOptions = withAction(
  "searchParentOptions",
  searchParentsSchema,
  async (input) => {
    await requireActionUser();
    return searchSubtaskParents(input);
  },
);

/** VIEW-7 selector: another event of a group linked to the ticket. */
export const getErrorEvent = withAction(
  "getErrorEvent",
  errorEventRefSchema,
  async (input) => {
    await requireActionUser();
    const supabase = await createClient();
    const event = await loadErrorEvent(supabase, input.orgId, input.eventId);
    if (!event) throw new AppError("not_found");
    return event;
  },
);

/**
 * VIEW-7 raw viewer: `raw_fragment ?? delivery.raw_body` (or raw_text),
 * pretty-printed and capped at 1 MB for display.
 */
export const getRawPayload = withAction(
  "getRawPayload",
  errorEventRefSchema,
  async (input) => {
    await requireActionUser();
    const supabase = await createClient();
    const { data: event, error } = await supabase
      .from("error_events")
      .select("raw_fragment, delivery_id")
      .eq("organization_id", input.orgId)
      .eq("id", input.eventId)
      .maybeSingle();
    if (error) throw toAppError(error);
    if (!event) throw new AppError("not_found");

    let text: string | null = null;
    if (event.raw_fragment !== null) {
      text = JSON.stringify(event.raw_fragment, null, 2);
    } else if (event.delivery_id) {
      const { data: delivery, error: deliveryError } = await supabase
        .from("integration_deliveries")
        .select("raw_body, raw_text")
        .eq("organization_id", input.orgId)
        .eq("id", event.delivery_id)
        .maybeSingle();
      if (deliveryError) throw toAppError(deliveryError);
      if (delivery?.raw_body !== null && delivery?.raw_body !== undefined) {
        text = JSON.stringify(delivery.raw_body, null, 2);
      } else if (delivery?.raw_text) {
        try {
          text = JSON.stringify(JSON.parse(delivery.raw_text), null, 2);
        } catch {
          text = delivery.raw_text;
        }
      }
    }
    if (text === null) return { text: null, truncated: false, size: 0 };
    const size = text.length;
    const truncated = size > RAW_DISPLAY_LIMIT;
    return {
      text: truncated ? text.slice(0, RAW_DISPLAY_LIMIT) : text,
      truncated,
      size,
    };
  },
);

const ATTACHMENTS_BUCKET = "attachments";

/** Removes the storage prefix <org>/<ticket>/; failures are only logged. */
async function removeTicketFiles(
  supabase: Awaited<ReturnType<typeof createClient>>,
  orgId: string,
  ticketId: string,
): Promise<void> {
  const prefix = `${orgId}/${ticketId}`;
  const { data: files, error: listError } = await supabase.storage
    .from(ATTACHMENTS_BUCKET)
    .list(prefix, { limit: 1000 });
  if (listError) {
    log.warn("tickets.delete.storage_list_failed", {
      orgId,
      prefix,
      outcome: listError.name,
    });
    return;
  }
  if (!files || files.length === 0) return;
  const { error: removeError } = await supabase.storage
    .from(ATTACHMENTS_BUCKET)
    .remove(files.map((f) => `${prefix}/${f.name}`));
  if (removeError) {
    log.warn("tickets.delete.storage_remove_failed", {
      orgId,
      prefix,
      outcome: removeError.name,
    });
  }
}

/**
 * Admin only (TKT-10): deletes the ticket (the DB deletes its subtasks with
 * it, delete_subtasks), then removes the storage prefixes <org>/<ticket>/ of
 * the ticket and those subtasks in parallel. A failed delete leaves the files
 * alone. Orphan window: a subtask created between the subtask lookup and the
 * delete is deleted by the trigger, but its files (if any were uploaded in
 * that window) stay in storage; cleanup failures are logged, not retried.
 */
export const deleteTicket = withAction(
  "deleteTicket",
  ticketRefSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();

    const { data: subtasks, error: subtasksError } = await supabase
      .from("tickets")
      .select("id")
      .eq("organization_id", input.orgId)
      .eq("parent_id", input.ticketId)
      .eq("type", "subtask");
    if (subtasksError) throw toAppError(subtasksError);

    const { data, error } = await supabase
      .from("tickets")
      .delete()
      .eq("organization_id", input.orgId)
      .eq("id", input.ticketId)
      .select("id");
    if (error) throw toAppError(error);
    if (!data || data.length === 0) throw new AppError("forbidden");

    await Promise.all(
      [input.ticketId, ...(subtasks ?? []).map((s) => s.id)].map((ticketId) =>
        removeTicketFiles(supabase, input.orgId, ticketId),
      ),
    );
    return { deleted: true };
  },
);
