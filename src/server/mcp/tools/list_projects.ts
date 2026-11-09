import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { listProjects } from "@/server/services/projects";
import { withToolErrors } from "../errors";

export function registerListProjects(server: McpServer): void {
  server.registerTool(
    "list_projects",
    {
      title: "List projects",
      description:
        "List the projects of the organization this token belongs to. Use the returned `key` (for example OPS) as projectKey in other tools. Archived projects are read-only and hidden unless includeArchived is true.",
      inputSchema: {
        includeArchived: z
          .boolean()
          .default(false)
          .describe("Also return archived (read-only) projects."),
      },
      outputSchema: {
        projects: z.array(
          z.object({
            id: z.string(),
            key: z.string(),
            name: z.string(),
            description: z.string().nullable(),
            archived: z.boolean(),
          }),
        ),
      },
      annotations: { readOnlyHint: true },
    },
    withToolErrors("list_projects", async (args, ctx) => {
      const projects = await listProjects(ctx.db, ctx, {
        includeArchived: args.includeArchived,
      });
      return {
        projects: projects.map((p) => ({
          id: p.id,
          key: p.key,
          name: p.name,
          description: p.description,
          archived: p.archived_at !== null,
        })),
      };
    }),
  );
}
