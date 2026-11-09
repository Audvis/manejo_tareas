import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { moveTicket } from "@/server/services/tickets";
import { getSummary, ticketSummarySchema } from "../dto";
import { ToolError, withToolErrors } from "../errors";
import { projectStatuses, resolveTicket, TicketRef } from "../refs";

export function registerTransitionTicket(server: McpServer): void {
  server.registerTool(
    "transition_ticket",
    {
      title: "Transition ticket",
      description:
        "Move a ticket to another status of its project (for example in_progress or done). The ticket goes to the bottom of the target board column. An unknown status returns status_not_in_project with details.validStatuses; a workflow that forbids the move returns transition_not_allowed.",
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
      await moveTicket(ctx.db, ctx, ref.id, args.status, null);
      return {
        ticket: await getSummary(ctx, ref.id),
        from: ref.statusKey,
        to: args.status,
      };
    }),
  );
}
