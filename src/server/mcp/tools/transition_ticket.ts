import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { closeWarning, moveTicket } from "@/server/services/tickets";
import { getSummary, ticketSummarySchema } from "../dto";
import { ToolError, withToolErrors } from "../errors";
import { projectStatuses, resolveTicket, TicketRef } from "../refs";

export function registerTransitionTicket(server: McpServer): void {
  server.registerTool(
    "transition_ticket",
    {
      title: "Transition ticket",
      description:
        "Move a ticket to another status of its project (for example in_progress or done). The ticket goes to the bottom of the target board column. An unknown status returns status_not_in_project with details.validStatuses; a workflow that forbids the move returns transition_not_allowed. Closing a bug/task/story that still has open subtasks succeeds; the result then has openSubtasks > 0 and a warning.",
      inputSchema: {
        ticket: TicketRef,
        status: z
          .string()
          .min(1)
          .max(50)
          .describe("Target status key (see list_statuses)."),
      },
      outputSchema: {
        ticket: ticketSummarySchema,
        from: z.string(),
        to: z.string(),
        openSubtasks: z
          .number()
          .describe(
            "Subtasks still open when this transition closed the ticket (moved it from a not-done to a done status); 0 otherwise.",
          ),
        warning: z.string().optional(),
      },
    },
    withToolErrors("transition_ticket", async (args, ctx) => {
      const ref = await resolveTicket(ctx, args.ticket);
      const statuses = await projectStatuses(ctx, ref.projectId);
      if (!statuses.some((s) => s.key === args.status)) {
        throw new ToolError("status_not_in_project", {
          validStatuses: statuses.map((s) => s.key),
        });
      }
      // Null rank: bottom of the target column (§4.8).
      const row = await moveTicket(ctx.db, ctx, ref.id, args.status, null);
      // Warn only when this transition closed the ticket (not done -> done).
      const openSubtasks = await closeWarning(
        ctx.db,
        ctx,
        row,
        ref.statusCategory,
      );
      return {
        ticket: await getSummary(ctx, ref.id),
        from: ref.statusKey,
        to: args.status,
        openSubtasks,
        ...(openSubtasks > 0
          ? {
              warning: `Closed with ${openSubtasks} open subtask${openSubtasks === 1 ? "" : "s"}.`,
            }
          : {}),
      };
    }),
  );
}
