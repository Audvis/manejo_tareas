import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { TICKET_PRIORITIES, TICKET_TYPES } from "@/lib/domain/enums";
import { projectKeySchema } from "@/lib/domain/project-key";
import {
  dueDate,
  ticketDescription,
  ticketLabels,
  ticketTitle,
} from "@/lib/domain/schemas";
import { createTicket } from "@/server/services/tickets";
import { getSummary, ticketSummarySchema } from "../dto";
import { ToolError, withToolErrors } from "../errors";
import {
  MemberRef,
  projectStatuses,
  resolveMember,
  resolveProject,
  resolveTicket,
  TicketRef,
} from "../refs";

export function registerCreateTicket(server: McpServer): void {
  server.registerTool(
    "create_ticket",
    {
      title: "Create ticket",
      description:
        "Create a ticket in a project. It is recorded as created by this API token (source mcp) and placed at the bottom of its board column. Without `status` it starts in the project's initial status. Labels that do not exist yet are created. Hierarchy: epic -> bug/task/story -> subtask. A subtask (type subtask) is a full ticket and requires `parent`: a bug, task or story of the same project (subtask_requires_parent, invalid_subtask_parent).",
      inputSchema: {
        projectKey: projectKeySchema.describe("Project key, for example OPS."),
        type: z
          .enum(TICKET_TYPES)
          .default("task")
          .describe("bug, task, story, epic or subtask (needs `parent`)."),
        title: ticketTitle,
        description: ticketDescription
          .optional()
          .describe("Markdown description."),
        priority: z.enum(TICKET_PRIORITIES).default("medium"),
        assignee: MemberRef.optional(),
        labels: ticketLabels.optional().describe("Label names (max 20)."),
        parent: TicketRef.optional().describe(
          "Parent ticket key or id. For bug/task/story: an epic of the same project (optional). For subtask: a bug, task or story of the same project (required). Epics cannot have a parent.",
        ),
        dueDate: dueDate.optional().describe("Due date as YYYY-MM-DD."),
        status: z
          .string()
          .min(1)
          .max(50)
          .optional()
          .describe("Initial status key (see list_statuses)."),
      },
      outputSchema: { ticket: ticketSummarySchema },
    },
    withToolErrors("create_ticket", async (args, ctx) => {
      const project = await resolveProject(ctx, args.projectKey);
      if (args.status) {
        const statuses = await projectStatuses(ctx, project.id);
        if (!statuses.some((s) => s.key === args.status)) {
          throw new ToolError("status_not_in_project", {
            validStatuses: statuses.map((s) => s.key),
          });
        }
      }
      const [assigneeId, parent] = await Promise.all([
        args.assignee ? resolveMember(ctx, args.assignee) : null,
        args.parent ? resolveTicket(ctx, args.parent) : null,
      ]);
      const row = await createTicket(ctx.db, ctx, {
        projectId: project.id,
        type: args.type,
        title: args.title,
        description: args.description ?? null,
        priority: args.priority,
        assigneeId,
        parentId: parent?.id ?? null,
        dueDate: args.dueDate ?? null,
        labels: args.labels ?? [],
        source: "mcp",
        statusKey: args.status ?? null,
      });
      return { ticket: await getSummary(ctx, row.id) };
    }),
  );
}
