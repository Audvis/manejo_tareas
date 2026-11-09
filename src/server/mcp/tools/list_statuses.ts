import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { createTranslator } from "next-intl";
import { z } from "zod";
import { STATUS_CATEGORIES, WORKFLOW_MODES } from "@/lib/domain/enums";
import { projectKeySchema } from "@/lib/domain/project-key";
import { toAppError } from "@/server/db/errors";
import en from "../../../../messages/en.json";
import { withToolErrors } from "../errors";
import { projectStatuses, resolveProject } from "../refs";

const tStatus = createTranslator({
  locale: "en",
  messages: en,
  namespace: "tickets.status",
});

export function registerListStatuses(server: McpServer): void {
  server.registerTool(
    "list_statuses",
    {
      title: "List statuses",
      description:
        "List the workflow statuses (board columns) of a project in board order. The `key` values are the valid targets for transition_ticket and the `status` filter of search_tickets.",
      inputSchema: {
        projectKey: projectKeySchema.describe("Project key, for example OPS."),
      },
      outputSchema: {
        statuses: z.array(
          z.object({
            key: z.string(),
            name: z.string(),
            category: z.enum(STATUS_CATEGORIES),
            position: z.number(),
          }),
        ),
        workflowMode: z.enum(WORKFLOW_MODES),
      },
      annotations: { readOnlyHint: true },
    },
    withToolErrors("list_statuses", async (args, ctx) => {
      const project = await resolveProject(ctx, args.projectKey);
      const [statuses, mode] = await Promise.all([
        projectStatuses(ctx, project.id),
        ctx.db
          .from("projects")
          .select("workflow_mode")
          .eq("id", project.id)
          .single(),
      ]);
      if (mode.error) throw toAppError(mode.error);
      return {
        statuses: statuses.map((s) => ({
          key: s.key,
          name:
            s.name ??
            (tStatus.has(s.key as never) ? tStatus(s.key as never) : s.key),
          category: s.category,
          position: s.position,
        })),
        workflowMode: mode.data.workflow_mode,
      };
    }),
  );
}
