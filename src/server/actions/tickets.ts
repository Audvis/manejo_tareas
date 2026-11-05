"use server";

import {
  createTicketSchema,
  ticketRefSchema,
  updateTicketSchema,
} from "@/lib/domain/schemas";
import { createClient } from "@/lib/supabase/server";
import { requireActionUser, requireOrgRole } from "@/server/auth/require";
import { AppError, toAppError } from "@/server/db/errors";
import { log } from "@/server/log";
import {
  createTicket as createTicketService,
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

const ATTACHMENTS_BUCKET = "attachments";

/** Admin only (TKT-10): removes the storage prefix <org>/<ticket>/ first. */
export const deleteTicket = withAction(
  "deleteTicket",
  ticketRefSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();

    const prefix = `${input.orgId}/${input.ticketId}`;
    const { data: files, error: listError } = await supabase.storage
      .from(ATTACHMENTS_BUCKET)
      .list(prefix, { limit: 1000 });
    if (listError) {
      log.warn("tickets.delete.storage_list_failed", {
        orgId: input.orgId,
        prefix,
        outcome: listError.name,
      });
    } else if (files && files.length > 0) {
      const paths = files.map((f) => `${prefix}/${f.name}`);
      const { error: removeError } = await supabase.storage
        .from(ATTACHMENTS_BUCKET)
        .remove(paths);
      if (removeError) {
        log.warn("tickets.delete.storage_remove_failed", {
          orgId: input.orgId,
          prefix,
          outcome: removeError.name,
        });
      }
    }

    const { data, error } = await supabase
      .from("tickets")
      .delete()
      .eq("organization_id", input.orgId)
      .eq("id", input.ticketId)
      .select("id");
    if (error) throw toAppError(error);
    if (!data || data.length === 0) throw new AppError("forbidden");
    return { deleted: true };
  },
);
