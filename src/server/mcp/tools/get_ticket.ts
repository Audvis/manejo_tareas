import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { COMMENT_KINDS } from "@/lib/domain/enums";
import { toAppError } from "@/server/db/errors";
import {
  errorGroupSchema,
  getSummary,
  GROUP_COLUMNS,
  latestEventRow,
  principalRefSchema,
  SUMMARY_COLUMNS,
  ticketSummarySchema,
  toEventDTO,
  toGroupDTO,
  toSummaries,
  type GroupRow,
  type SummaryRow,
} from "../dto";
import { withToolErrors } from "../errors";
import { resolveTicket, TicketRef } from "../refs";

export function registerGetTicket(server: McpServer): void {
  server.registerTool(
    "get_ticket",
    {
      title: "Get ticket",
      description:
        "Get one ticket with everything needed to work on it: all fields, description, labels, the parent ticket, children (tickets of an epic), subtasks (of a bug, task or story) with done/total progress, the most recent comments, attachment metadata, and for tickets created from errors (Sentry, CloudWatch, webhooks) each linked error group with its latest normalized event: stack trace, breadcrumbs, tags, request, user, release, environment, occurrence count and source URL. Set includeRaw to also get the raw provider payload (capped at 256 KB).",
      inputSchema: {
        ticket: TicketRef,
        includeRaw: z
          .boolean()
          .default(false)
          .describe("Include the raw provider payload of each latest event."),
        commentsLimit: z
          .number()
          .int()
          .min(1)
          .max(200)
          .default(50)
          .describe("How many of the most recent comments to return."),
      },
      outputSchema: {
        ticket: ticketSummarySchema.extend({
          description: z.string().nullable(),
        }),
        parent: ticketSummarySchema
          .nullable()
          .describe(
            "The parent: an epic, or for a subtask its bug/task/story.",
          ),
        children: z
          .array(ticketSummarySchema)
          .describe("Tickets of an epic (empty for other types)."),
        subtasks: z
          .array(ticketSummarySchema)
          .describe("Subtasks of a bug, task or story."),
        subtaskProgress: z.object({ done: z.number(), total: z.number() }),
        comments: z.array(
          z.object({
            id: z.string(),
            author: principalRefSchema.nullable(),
            kind: z.enum(COMMENT_KINDS),
            body: z.string(),
            createdAt: z.string(),
            editedAt: z.string().nullable(),
          }),
        ),
        attachments: z.array(
          z.object({
            id: z.string(),
            fileName: z.string(),
            mimeType: z.string().nullable(),
            sizeBytes: z.number(),
            uploadedBy: z.string().nullable(),
            createdAt: z.string(),
          }),
        ),
        errors: z.array(errorGroupSchema),
      },
      annotations: { readOnlyHint: true },
    },
    withToolErrors("get_ticket", async (args, ctx) => {
      const ref = await resolveTicket(ctx, args.ticket);
      const [summary, details, children, comments, attachments, groups] =
        await Promise.all([
          getSummary(ctx, ref.id),
          ctx.db
            .from("tickets")
            .select("description, parent_id")
            .eq("id", ref.id)
            .single(),
          ctx.db
            .from("ticket_cards")
            .select(SUMMARY_COLUMNS)
            .eq("parent_id", ref.id)
            .order("created_at"),
          ctx.db
            .from("comments")
            .select(
              "id, kind, body, created_at, edited_at, author:principals(id, kind, display_name)",
            )
            .eq("ticket_id", ref.id)
            .order("created_at", { ascending: false })
            .limit(args.commentsLimit),
          ctx.db
            .from("attachments")
            .select(
              "id, file_name, mime_type, size_bytes, uploaded_by, created_at",
            )
            .eq("ticket_id", ref.id)
            .order("created_at"),
          ctx.db
            .from("error_groups")
            .select(GROUP_COLUMNS)
            .eq("ticket_id", ref.id)
            .order("last_seen", { ascending: false }),
        ]);
      for (const r of [details, children, comments, attachments, groups]) {
        if (r.error) throw toAppError(r.error);
      }

      const errors = await Promise.all(
        ((groups.data ?? []) as GroupRow[]).map(async (g) => {
          const row = await latestEventRow(ctx, g, args.includeRaw);
          const event = row
            ? await toEventDTO(ctx, row, args.includeRaw)
            : null;
          return toGroupDTO(g, event);
        }),
      );

      const parentId = details.data?.parent_id ?? null;
      const [parent, childSummaries] = await Promise.all([
        parentId ? getSummary(ctx, parentId) : null,
        toSummaries(ctx, (children.data ?? []) as unknown as SummaryRow[]),
      ]);
      const subtasks = childSummaries.filter((c) => c.type === "subtask");
      return {
        ticket: { ...summary, description: details.data?.description ?? null },
        parent,
        children: childSummaries.filter((c) => c.type !== "subtask"),
        subtasks,
        subtaskProgress: {
          done: subtasks.filter((s) => s.statusCategory === "done").length,
          total: subtasks.length,
        },
        comments: (comments.data ?? []).reverse().map((c) => ({
          id: c.id,
          author: c.author
            ? {
                id: c.author.id,
                kind: c.author.kind,
                displayName: c.author.display_name,
              }
            : null,
          kind: c.kind,
          body: c.body,
          createdAt: c.created_at,
          editedAt: c.edited_at,
        })),
        attachments: (attachments.data ?? []).map((a) => ({
          id: a.id,
          fileName: a.file_name,
          mimeType: a.mime_type,
          sizeBytes: a.size_bytes,
          uploadedBy: a.uploaded_by,
          createdAt: a.created_at,
        })),
        errors,
      };
    }),
  );
}
