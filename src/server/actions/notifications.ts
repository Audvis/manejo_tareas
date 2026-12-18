"use server";

import {
  markNotificationsReadSchema,
  watchTicketSchema,
} from "@/lib/domain/schemas";
import { createClient } from "@/lib/supabase/server";
import { requireActionUser } from "@/server/auth/require";
import { toAppError } from "@/server/db/errors";
import { withAction } from "./_with-action";

/** Watch or unwatch a ticket for the signed-in user. RLS decides. */
export const setWatching = withAction(
  "setWatching",
  watchTicketSchema,
  async (input) => {
    const user = await requireActionUser();
    const supabase = await createClient();
    if (input.watch) {
      const { error } = await supabase
        .from("ticket_watchers")
        .upsert(
          { organization_id: input.orgId, ticket_id: input.ticketId },
          { onConflict: "ticket_id,user_id", ignoreDuplicates: true },
        );
      if (error) throw toAppError(error);
    } else {
      const { error } = await supabase
        .from("ticket_watchers")
        .delete()
        .eq("ticket_id", input.ticketId)
        .eq("user_id", user.id);
      if (error) throw toAppError(error);
    }
    return { watching: input.watch };
  },
);

/** Marks your notifications read: the given ids, or all of the org. */
export const markNotificationsRead = withAction(
  "markNotificationsRead",
  markNotificationsReadSchema,
  async (input) => {
    const user = await requireActionUser();
    const supabase = await createClient();
    let query = supabase
      .from("notifications")
      .update({ read_at: new Date().toISOString() })
      .eq("organization_id", input.orgId)
      .eq("recipient_id", user.id)
      .is("read_at", null);
    if (input.ids) query = query.in("id", input.ids);
    const { error } = await query;
    if (error) throw toAppError(error);
    return { read: true };
  },
);
