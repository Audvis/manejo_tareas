import "server-only";
import { z } from "zod";
import { CARD_COLUMNS, toCard, type TicketCardData } from "@/lib/board/cards";
import {
  TICKET_PRIORITIES,
  TICKET_SOURCES,
  TICKET_TYPES,
} from "@/lib/domain/enums";
import { toPrefixTsQuery } from "@/lib/domain/search";
import { showSubtasks } from "@/lib/domain/subtasks";
import { parseTicketKey } from "@/lib/domain/ticket-key";
import { createClient } from "@/lib/supabase/server";
import { toAppError } from "@/server/db/errors";

// design §10 List (VIEW-4/5, SEC-3): search params parsed by zod, invalid
// entries dropped silently so a hand-edited URL still renders.

export const LIST_PAGE_SIZE = 50;
export const LIST_SORTS = ["created", "updated", "priority", "due"] as const;
export type ListSort = (typeof LIST_SORTS)[number];

const statusKey = z.string().regex(/^[a-z][a-z0-9_]{1,31}$/);
const assignee = z.union([z.literal("me"), z.literal("unassigned"), z.uuid()]);
const labelName = z.string().trim().min(1).max(50);

/** A comma list keeping only the entries the item schema accepts. */
function csv<T>(item: z.ZodType<T>) {
  return z
    .string()
    .transform((s) => [
      ...new Set(
        s
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean)
          .flatMap((x) => {
            const r = item.safeParse(x);
            return r.success ? [r.data] : [];
          }),
      ),
    ])
    .catch([]);
}

export const listSearchSchema = z.object({
  status: csv(statusKey).optional(),
  assignee: csv(assignee).optional(),
  priority: csv(z.enum(TICKET_PRIORITIES)).optional(),
  type: csv(z.enum(TICKET_TYPES)).optional(),
  label: csv(labelName).optional(),
  source: csv(z.enum(TICKET_SOURCES)).optional(),
  subtasks: z.string().optional().catch(undefined),
  q: z.string().trim().max(200).optional().catch(undefined),
  sort: z.enum(LIST_SORTS).optional().catch(undefined),
  dir: z.enum(["asc", "desc"]).optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(10_000).optional().catch(undefined),
});

export type ListFilters = {
  status: string[];
  assignee: string[];
  priority: (typeof TICKET_PRIORITIES)[number][];
  type: (typeof TICKET_TYPES)[number][];
  label: string[];
  source: (typeof TICKET_SOURCES)[number][];
  /** Subtasks are hidden unless `subtasks=1` or `type` includes subtask. */
  subtasks: boolean;
  q: string;
  sort: ListSort;
  dir: "asc" | "desc";
  page: number;
};

type RawParams = Record<string, string | string[] | undefined>;

export function parseListParams(raw: RawParams): ListFilters {
  const flat: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string") flat[k] = v;
    else if (Array.isArray(v)) flat[k] = v.join(",");
  }
  const p = listSearchSchema.parse(flat);
  return {
    status: p.status ?? [],
    assignee: p.assignee ?? [],
    priority: p.priority ?? [],
    type: p.type ?? [],
    label: p.label ?? [],
    source: p.source ?? [],
    subtasks: showSubtasks({ subtasks: p.subtasks, types: p.type }),
    q: p.q ?? "",
    sort: p.sort ?? "updated",
    dir: p.dir ?? "desc",
    page: p.page ?? 1,
  };
}

export type ListResult = {
  rows: TicketCardData[];
  total: number;
  page: number;
  pageSize: number;
};

const SORT_COLUMN: Record<ListSort, string> = {
  created: "created_at",
  updated: "updated_at",
  priority: "priority",
  due: "due_date",
};

/** Quotes a PostgREST filter value that contains reserved characters. */
function quote(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

export async function listTickets(input: {
  orgId: string;
  projectId?: string;
  userId: string;
  filters: ListFilters;
}): Promise<ListResult> {
  const { filters: f } = input;
  const supabase = await createClient();
  const empty = { rows: [], total: 0, page: f.page, pageSize: LIST_PAGE_SIZE };

  let labelIds: string[] = [];
  if (f.label.length > 0) {
    const { data: labels } = await supabase
      .from("labels")
      .select("id, name")
      .eq("organization_id", input.orgId)
      .limit(1000);
    const wanted = new Set(f.label.map((n) => n.toLowerCase()));
    labelIds = (labels ?? [])
      .filter((l) => wanted.has(l.name.toLowerCase()))
      .map((l) => l.id);
    if (labelIds.length === 0) return empty;
  }

  let query = supabase
    .from("ticket_cards")
    .select(CARD_COLUMNS, { count: "exact" })
    .eq("organization_id", input.orgId);
  if (input.projectId) query = query.eq("project_id", input.projectId);
  if (f.status.length > 0) query = query.in("status_key", f.status);
  if (f.priority.length > 0) query = query.in("priority", f.priority);
  if (f.type.length > 0) query = query.in("type", f.type);
  if (!f.subtasks) query = query.neq("type", "subtask");
  if (f.source.length > 0) query = query.in("source", f.source);
  if (labelIds.length > 0) query = query.overlaps("label_ids", labelIds);

  if (f.assignee.length > 0) {
    const ids = f.assignee
      .map((a) => (a === "me" ? input.userId : a))
      .filter((a) => a !== "unassigned");
    const unassigned = f.assignee.includes("unassigned");
    if (unassigned && ids.length > 0) {
      query = query.or(`assignee_id.in.(${ids.join(",")}),assignee_id.is.null`);
    } else if (unassigned) {
      query = query.is("assignee_id", null);
    } else {
      query = query.in("assignee_id", ids);
    }
  }

  if (f.q) {
    const tsquery = toPrefixTsQuery(f.q);
    const key = parseTicketKey(f.q);
    if (tsquery && key) {
      query = query.or(
        `key.eq.${key},search_vector.fts(simple).${quote(tsquery)}`,
      );
    } else if (tsquery) {
      query = query.textSearch("search_vector", tsquery, { config: "simple" });
    } else if (key) {
      query = query.eq("key", key);
    }
  }

  const ascending = f.dir === "asc";
  query = query
    .order(SORT_COLUMN[f.sort], { ascending, nullsFirst: false })
    .order("created_at", { ascending: false })
    .order("id");

  const from = (f.page - 1) * LIST_PAGE_SIZE;
  const { data, error, count } = await query.range(
    from,
    from + LIST_PAGE_SIZE - 1,
  );
  if (error) {
    // Page past the end (PGRST103): no rows; the pager offers page 1.
    if (error.code === "PGRST103") return empty;
    throw toAppError(error);
  }
  return {
    rows: (data ?? []).map(toCard),
    total: count ?? 0,
    page: f.page,
    pageSize: LIST_PAGE_SIZE,
  };
}
