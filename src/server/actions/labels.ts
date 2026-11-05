"use server";

import { setTicketLabelsSchema } from "@/lib/domain/schemas";
import { createClient } from "@/lib/supabase/server";
import { requireActionUser } from "@/server/auth/require";
import { setTicketLabels as setTicketLabelsService } from "@/server/services/tickets";
import { withAction } from "./_with-action";

// TKT-7: labels are created on the fly by name (case-insensitive) in
// set_ticket_labels, which also writes label_added/label_removed activity.
export const setTicketLabels = withAction(
  "setTicketLabels",
  setTicketLabelsSchema,
  async (input) => {
    await requireActionUser();
    const supabase = await createClient();
    await setTicketLabelsService(
      supabase,
      { orgId: input.orgId, actorKind: "user" },
      input.ticketId,
      input.labels,
    );
    return { labels: input.labels };
  },
);
