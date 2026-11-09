import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { ORG_ROLES } from "@/lib/domain/enums";
import { toAppError } from "@/server/db/errors";
import { withToolErrors } from "../errors";

export function registerListMembers(server: McpServer): void {
  server.registerTool(
    "list_members",
    {
      title: "List members",
      description:
        "List the people in the organization with their role. Use `id` or `email` as the assignee of create_ticket, assign_ticket or search_tickets.",
      inputSchema: {},
      outputSchema: {
        members: z.array(
          z.object({
            id: z.string(),
            displayName: z.string(),
            email: z.string().nullable(),
            role: z.enum(ORG_ROLES),
          }),
        ),
      },
      annotations: { readOnlyHint: true },
    },
    withToolErrors("list_members", async (_args, ctx) => {
      // Identities are embedded from the org-filtered membership row (§2.3).
      const { data, error } = await ctx.db
        .from("organization_members")
        .select("user_id, role, profiles(id, display_name, email, avatar_url)")
        .order("created_at");
      if (error) throw toAppError(error);
      return {
        members: (data ?? []).map((m) => ({
          id: m.user_id,
          displayName: m.profiles?.display_name ?? m.user_id,
          email: m.profiles?.email ?? null,
          role: m.role,
        })),
      };
    }),
  );
}
