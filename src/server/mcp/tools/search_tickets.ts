import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import {
  TICKET_PRIORITIES,
  TICKET_SOURCES,
  TICKET_TYPES,
} from "@/lib/domain/enums";
import { projectKeySchema } from "@/lib/domain/project-key";
import { toPrefixTsQuery } from "@/lib/domain/search";
import { parseTicketKey } from "@/lib/domain/ticket-key";
import { toAppError } from "@/server/db/errors";
import {
  SUMMARY_COLUMNS,
  ticketSummarySchema,
  toSummaries,
  type SummaryRow,
} from "../dto";
import { withToolErrors } from "../errors";
import { MemberRef, resolveMember, resolveProject } from "../refs";

const SORTS = ["updated", "created", "priority", "due"] as const;
const SORT: Record<
  (typeof SORTS)[number],
  { column: string; ascending: boolean }
> = {
  updated: { column: "updated_at", ascending: false },
  created: { column: "created_at", ascending: false },
  priority: { column: "priority", ascending: false },
  due: { column: "due_date", ascending: true },
};

/** Quotes a PostgREST filter value that contains reserved characters. */
function quote(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export function registerSearchTickets(server: McpServer): void {
  server.registerTool(
    "search_tickets",
    {
      title: "Search tickets",
      description:
        "Search tickets of the organization with optional filters, combined with AND. `text` matches words in the key, title and description (prefix match) or an exact ticket key. Results are paginated: pass `nextOffset` back as `offset` to get the next page. Subtasks are included unless `type` filters them out.",
      inputSchema: {
        projectKey: projectKeySchema
          .optional()
          .describe("Only tickets of this project."),
        status: z
          .array(z.string().min(1).max(50))
          .max(10)
          .optional()
          .describe("Status keys (see list_statuses), any of them."),
        assignee: MemberRef.optional().describe(
          'Member UUID or email, or "unassigned".',
        ),
        priority: z.array(z.enum(TICKET_PRIORITIES)).optional(),
        type: z
          .array(z.enum(TICKET_TYPES))
          .optional()
          .describe(
            'Ticket types, any of them; ["subtask"] returns only subtasks (each with its parentKey).',
          ),
        label: z
          .array(z.string().min(1).max(50))
          .max(10)
          .optional()
          .describe("Label names, any of them (case-insensitive)."),
        source: z
          .array(z.enum(TICKET_SOURCES))
          .optional()
          .describe("Where the ticket came from, for example sentry or mcp."),
        updatedSince: z.iso
          .datetime({ offset: true })
          .optional()
          .describe("ISO 8601 timestamp; only tickets updated at or after it."),
        text: z.string().max(200).optional(),
        limit: z.number().int().min(1).max(100).default(20),
        offset: z.number().int().min(0).max(10_000).default(0),
        sort: z
          .enum(SORTS)
          .default("updated")
          .describe(
            "updated/created: newest first; priority: highest first; due: soonest first.",
          ),
      },
      outputSchema: {
        tickets: z.array(ticketSummarySchema),
        total: z.number(),
        limit: z.number(),
        offset: z.number(),
        nextOffset: z.number().nullable(),
      },
      annotations: { readOnlyHint: true },
    },
    withToolErrors("search_tickets", async (args, ctx) => {
      const empty = {
        tickets: [],
        total: 0,
        limit: args.limit,
        offset: args.offset,
        nextOffset: null,
      };

      let query = ctx.db
        .from("ticket_cards")
        .select(SUMMARY_COLUMNS, { count: "exact" });
      if (args.projectKey) {
        const project = await resolveProject(ctx, args.projectKey);
        query = query.eq("project_id", project.id);
      }
      if (args.status?.length) query = query.in("status_key", args.status);
      if (args.priority?.length) query = query.in("priority", args.priority);
      if (args.type?.length) query = query.in("type", args.type);
      if (args.source?.length) query = query.in("source", args.source);
      if (args.updatedSince) query = query.gte("updated_at", args.updatedSince);
      if (args.assignee) {
        query =
          args.assignee === "unassigned"
            ? query.is("assignee_id", null)
            : query.eq("assignee_id", await resolveMember(ctx, args.assignee));
      }
      if (args.label?.length) {
        const { data: labels, error } = await ctx.db
          .from("labels")
          .select("id, name")
          .limit(1000);
        if (error) throw toAppError(error);
        const wanted = new Set(args.label.map((n) => n.toLowerCase()));
        const ids = (labels ?? [])
          .filter((l) => wanted.has(l.name.toLowerCase()))
          .map((l) => l.id);
        if (ids.length === 0) return empty;
        query = query.overlaps("label_ids", ids);
      }
      if (args.text?.trim()) {
        const tsquery = toPrefixTsQuery(args.text);
        const key = parseTicketKey(args.text);
        if (tsquery && key) {
          query = query.or(
            `key.eq.${key},search_vector.fts(simple).${quote(tsquery)}`,
          );
        } else if (tsquery) {
          query = query.textSearch("search_vector", tsquery, {
            config: "simple",
          });
        } else if (key) {
          query = query.eq("key", key);
        }
      }

      const sort = SORT[args.sort];
      const { data, error, count } = await query
        .order(sort.column, { ascending: sort.ascending, nullsFirst: false })
        .order("created_at", { ascending: false })
        .order("id")
        .range(args.offset, args.offset + args.limit - 1);
      if (error) {
        if (error.code === "PGRST103") return { ...empty, total: count ?? 0 };
        throw toAppError(error);
      }
      const tickets = await toSummaries(
        ctx,
        (data ?? []) as unknown as SummaryRow[],
      );
      const total = count ?? tickets.length;
      const next = args.offset + tickets.length;
      return {
        tickets,
        total,
        limit: args.limit,
        offset: args.offset,
        nextOffset: next < total && tickets.length > 0 ? next : null,
      };
    }),
  );
}
