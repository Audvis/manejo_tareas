import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { commentBody } from "@/lib/domain/schemas";
import { createComment } from "@/server/services/comments";
import { withToolErrors } from "../errors";
import { resolveTicket, TicketRef } from "../refs";

export function registerAddComment(server: McpServer): void {
  server.registerTool(
    "add_comment",
    {
      title: "Add comment",
      description:
        "Add a Markdown comment to a ticket. The comment is authored by this API token and appears in the ticket history.",
      inputSchema: {
        ticket: TicketRef,
        body: commentBody.describe("Comment text in Markdown (max 20000)."),
      },
      outputSchema: {
        comment: z.object({ id: z.string(), createdAt: z.string() }),
      },
    },
    withToolErrors("add_comment", async (args, ctx) => {
      const ref = await resolveTicket(ctx, args.ticket);
      // author_id = token principal; the comment_added activity takes its
      // actor from author_id (§4.6).
      const comment = await createComment(ctx.db, ctx, {
        ticketId: ref.id,
        body: args.body,
      });
      return { comment: { id: comment.id, createdAt: comment.created_at } };
    }),
  );
}
