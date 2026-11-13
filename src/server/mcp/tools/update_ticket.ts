import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { TICKET_PRIORITIES, TICKET_TYPES } from "@/lib/domain/enums";
import {
  dueDate,
  ticketDescription,
  ticketLabels,
  ticketTitle,
} from "@/lib/domain/schemas";
import { toAppError } from "@/server/db/errors";
import {
  setTicketLabels,
  updateTicketFields,
  type TicketFieldsPatch,
} from "@/server/services/tickets";
import { getSummary, ticketSummarySchema } from "../dto";
import { withToolErrors } from "../errors";
import { resolveTicket, TicketRef } from "../refs";

const FIELDS = [
  "title",
  "description",
  "priority",
  "type",
  "labels",
  "parent",
  "dueDate",
] as const;

const inputSchema = z
  .object({
    ticket: TicketRef,
    title: ticketTitle.optional(),
    description: ticketDescription
      .nullable()
      .optional()
      .describe("Markdown description; null clears it."),
    priority: z.enum(TICKET_PRIORITIES).optional(),
    type: z
      .enum(TICKET_TYPES)
      .optional()
      .describe(
        "A subtask cannot change type and no ticket can become a subtask (subtask_type_change); a ticket with subtasks cannot become an epic (has_subtasks).",
      ),
    labels: ticketLabels
      .optional()
      .describe("Replaces the whole label set; [] removes all labels."),
    parent: TicketRef.nullable()
      .optional()
      .describe(
        "Parent key or id: an epic for bug/task/story (null clears it), or a bug/task/story of the same project for a subtask (required, cannot be cleared).",
      ),
    dueDate: dueDate
      .nullable()
      .optional()
      .describe("YYYY-MM-DD; null clears it."),
  })
  .refine((v) => FIELDS.some((f) => v[f] !== undefined), {
    message: `Provide at least one of: ${FIELDS.join(", ")}`,
    path: ["title"],
  });

const sameSet = (a: string[], b: string[]) => {
  const x = new Set(a.map((s) => s.trim().toLowerCase()));
  const y = new Set(b.map((s) => s.trim().toLowerCase()));
  return x.size === y.size && [...x].every((v) => y.has(v));
};

export function registerUpdateTicket(server: McpServer): void {
  server.registerTool(
    "update_ticket",
    {
      title: "Update ticket",
      description:
        "Change one or more fields of a ticket. Only the fields you pass are touched; `changed` lists the ones whose value actually changed. Use transition_ticket for the status and assign_ticket for the assignee. Every change is recorded in the ticket history as made by this API token.",
      inputSchema,
      outputSchema: {
        ticket: ticketSummarySchema,
        changed: z.array(z.enum(FIELDS)),
      },
      annotations: { idempotentHint: true },
    },
    withToolErrors("update_ticket", async (args, ctx) => {
      const ref = await resolveTicket(ctx, args.ticket);
      const [current, labels] = await Promise.all([
        ctx.db
          .from("tickets")
          .select("title, description, priority, type, parent_id, due_date")
          .eq("id", ref.id)
          .single(),
        ctx.db
          .from("ticket_labels")
          .select("labels(name)")
          .eq("ticket_id", ref.id),
      ]);
      if (current.error) throw toAppError(current.error);
      if (labels.error) throw toAppError(labels.error);
      const before = current.data;

      const patch: TicketFieldsPatch = {};
      const changed: (typeof FIELDS)[number][] = [];
      if (args.title !== undefined && args.title.trim() !== before.title) {
        patch.title = args.title.trim();
        changed.push("title");
      }
      if (args.description !== undefined) {
        const value = args.description?.trim() ? args.description : null;
        if (value !== before.description) {
          patch.description = value;
          changed.push("description");
        }
      }
      if (args.priority !== undefined && args.priority !== before.priority) {
        patch.priority = args.priority;
        changed.push("priority");
      }
      if (args.type !== undefined && args.type !== before.type) {
        patch.type = args.type;
        changed.push("type");
      }
      if (args.parent !== undefined) {
        const parentId = args.parent
          ? (await resolveTicket(ctx, args.parent)).id
          : null;
        if (parentId !== before.parent_id) {
          patch.parent_id = parentId;
          changed.push("parent");
        }
      }
      if (args.dueDate !== undefined && args.dueDate !== before.due_date) {
        patch.due_date = args.dueDate;
        changed.push("dueDate");
      }

      if (Object.keys(patch).length > 0) {
        await updateTicketFields(ctx.db, ctx, ref.id, patch);
      }
      if (args.labels !== undefined) {
        const currentNames = (labels.data ?? [])
          .map((l) => l.labels?.name)
          .filter((n): n is string => typeof n === "string");
        if (!sameSet(currentNames, args.labels)) {
          await setTicketLabels(ctx.db, ctx, ref.id, args.labels);
          changed.push("labels");
        }
      }
      return { ticket: await getSummary(ctx, ref.id), changed };
    }),
  );
}
