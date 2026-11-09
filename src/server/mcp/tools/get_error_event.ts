import "server-only";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { DELIVERY_STATUSES } from "@/lib/domain/enums";
import { toAppError } from "@/server/db/errors";
import {
  errorEventSchema,
  errorGroupSchema,
  eventColumns,
  GROUP_COLUMNS,
  toEventDTO,
  toGroupDTO,
  type EventRow,
  type GroupRow,
} from "../dto";
import { ToolError, withToolErrors, type ToolCtx } from "../errors";
import { resolveTicket, TicketRef } from "../refs";

const inputSchema = z
  .object({
    eventId: z.uuid().optional().describe("An error event id."),
    groupId: z
      .uuid()
      .optional()
      .describe("An error group id (groupId in get_ticket errors)."),
    ticket: TicketRef.optional().describe(
      "A ticket key or id; uses its most recently seen error group.",
    ),
    includeRaw: z
      .boolean()
      .default(true)
      .describe("Include raw provider payloads (each capped at 256 KB)."),
    eventsLimit: z
      .number()
      .int()
      .min(1)
      .max(50)
      .default(10)
      .describe("How many recent events of the group to return."),
  })
  .refine(
    (v) =>
      [v.eventId, v.groupId, v.ticket].filter((x) => x !== undefined).length ===
      1,
    {
      message: "Provide exactly one of eventId, groupId or ticket",
      path: ["eventId"],
    },
  );

async function findGroup(
  ctx: ToolCtx,
  args: z.output<typeof inputSchema>,
): Promise<GroupRow> {
  let query = ctx.db.from("error_groups").select(GROUP_COLUMNS);
  if (args.eventId) {
    const { data, error } = await ctx.db
      .from("error_events")
      .select("group_id")
      .eq("id", args.eventId)
      .maybeSingle();
    if (error) throw toAppError(error);
    if (!data) throw new ToolError("not_found", { eventId: args.eventId });
    query = query.eq("id", data.group_id);
  } else if (args.groupId) {
    query = query.eq("id", args.groupId);
  } else {
    const ticket = await resolveTicket(ctx, args.ticket!);
    query = query
      .eq("ticket_id", ticket.id)
      .order("last_seen", { ascending: false })
      .limit(1);
  }
  const { data, error } = await query.maybeSingle();
  if (error) throw toAppError(error);
  if (!data) throw new ToolError("not_found");
  return data as GroupRow;
}

export function registerGetErrorEvent(server: McpServer): void {
  server.registerTool(
    "get_error_event",
    {
      title: "Get error event",
      description:
        "Get the full error context of an error group: the group summary, its most recent normalized events (stack frames, breadcrumbs, tags, contexts, request, user, extra) with the raw provider payload and the enriched Sentry event when available, and the inbound delivery of the latest event. Pass exactly one of eventId, groupId or ticket.",
      inputSchema,
      outputSchema: {
        group: errorGroupSchema,
        events: z.array(errorEventSchema),
        delivery: z
          .object({
            id: z.string(),
            receivedAt: z.string(),
            status: z.enum(DELIVERY_STATUSES),
            lastError: z.string().nullable(),
          })
          .nullable(),
      },
      annotations: { readOnlyHint: true },
    },
    withToolErrors("get_error_event", async (args, ctx) => {
      const group = await findGroup(ctx, args);
      const { data, error } = await ctx.db
        .from("error_events")
        .select(eventColumns(args.includeRaw))
        .eq("group_id", group.id)
        .order("created_at", { ascending: false })
        .limit(args.eventsLimit);
      if (error) throw toAppError(error);
      const rows = (data ?? []) as unknown as EventRow[];
      const events = await Promise.all(
        rows.map((row) => toEventDTO(ctx, row, args.includeRaw)),
      );

      const latest =
        rows.find((r) => r.id === group.last_event_id) ?? rows[0] ?? null;
      let delivery = null;
      if (latest?.delivery_id) {
        const res = await ctx.db
          .from("integration_deliveries")
          .select("id, received_at, status, last_error")
          .eq("id", latest.delivery_id)
          .maybeSingle();
        if (res.error) throw toAppError(res.error);
        if (res.data) {
          delivery = {
            id: res.data.id,
            receivedAt: res.data.received_at,
            status: res.data.status,
            lastError: res.data.last_error,
          };
        }
      }
      const latestEvent = latest
        ? (events[rows.indexOf(latest)] ?? null)
        : null;
      return { group: toGroupDTO(group, latestEvent), events, delivery };
    }),
  );
}
