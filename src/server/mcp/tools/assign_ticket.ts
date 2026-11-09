import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { updateTicket } from "@/server/services/tickets";
import { getSummary, ticketSummarySchema } from "../dto";
import { withToolErrors } from "../errors";
import { MemberRef, resolveMember, resolveTicket, TicketRef } from "../refs";

export function registerAssignTicket(server: McpServer): void {
  server.registerTool(
    "assign_ticket",
    {
      title: "Assign ticket",
      description:
        "Assign a ticket to a member of the organization (user id or email, see list_members), or pass null to unassign it. A person who is not a member returns assignee_not_member.",
      inputSchema: {
        ticket: TicketRef,
        assignee: MemberRef.nullable().describe(
          "Member UUID or email; null unassigns.",
        ),
      },
      outputSchema: { ticket: ticketSummarySchema },
      annotations: { idempotentHint: true },
    },
    withToolErrors("assign_ticket", async (args, ctx) => {
      const ref = await resolveTicket(ctx, args.ticket);
      const assigneeId = args.assignee
        ? await resolveMember(ctx, args.assignee)
        : null;
      await updateTicket(ctx.db, ctx, ref.id, {
        field: "assignee_id",
        value: assigneeId,
      });
      return { ticket: await getSummary(ctx, ref.id) };
    }),
  );
}
