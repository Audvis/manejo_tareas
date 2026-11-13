import type { SupabaseClient } from "@supabase/supabase-js";
import type {
  StatusCategory,
  TicketPriority,
  TicketSource,
  TicketType,
} from "@/lib/domain/enums";
import type { Database } from "@/lib/supabase/database.types";

// design §10: board and list rows come from the ticket_cards view. Shared by
// the server queries and the board's realtime refetch (browser client).

export const CARD_COLUMNS =
  "id, project_id, key, number, type, title, status_id, status_key, status_category, priority, assignee_id, assignee_display_name, assignee_avatar_url, due_date, source, rank, labels, error_count, created_at, updated_at, parent_id, parent_key";

export type CardLabel = { id: string; name: string; color: string | null };

export type TicketCardData = {
  id: string;
  projectId: string;
  key: string;
  number: number;
  type: TicketType;
  title: string;
  statusId: string;
  statusKey: string;
  statusCategory: StatusCategory;
  priority: TicketPriority;
  assigneeId: string | null;
  assigneeName: string | null;
  assigneeAvatarUrl: string | null;
  dueDate: string | null;
  source: TicketSource;
  rank: string;
  labels: CardLabel[];
  errorCount: number | null;
  createdAt: string;
  updatedAt: string;
  /** Set for subtasks (cards show the parent key). */
  parentId: string | null;
  parentKey: string | null;
};

type CardRow = Pick<
  Database["public"]["Views"]["ticket_cards"]["Row"],
  | "id"
  | "project_id"
  | "key"
  | "number"
  | "type"
  | "title"
  | "status_id"
  | "status_key"
  | "status_category"
  | "priority"
  | "assignee_id"
  | "assignee_display_name"
  | "assignee_avatar_url"
  | "due_date"
  | "source"
  | "rank"
  | "labels"
  | "error_count"
  | "created_at"
  | "updated_at"
  | "parent_id"
  | "parent_key"
>;

function asLabels(value: unknown): CardLabel[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (l): l is CardLabel =>
      typeof l === "object" &&
      l !== null &&
      typeof (l as CardLabel).id === "string" &&
      typeof (l as CardLabel).name === "string",
  );
}

export function toCard(row: CardRow): TicketCardData {
  return {
    id: row.id!,
    projectId: row.project_id!,
    key: row.key!,
    number: row.number!,
    type: row.type!,
    title: row.title!,
    statusId: row.status_id!,
    statusKey: row.status_key!,
    statusCategory: row.status_category!,
    priority: row.priority!,
    assigneeId: row.assignee_id,
    assigneeName: row.assignee_display_name,
    assigneeAvatarUrl: row.assignee_avatar_url,
    dueDate: row.due_date,
    source: row.source!,
    rank: row.rank!,
    labels: asLabels(row.labels),
    errorCount: row.error_count,
    createdAt: row.created_at!,
    updatedAt: row.updated_at!,
    parentId: row.parent_id,
    parentKey: row.parent_key,
  };
}

/** Board order: (rank, created_at, id), ranks compared bytewise like collate "C". */
export function compareCards(a: TicketCardData, b: TicketCardData): number {
  if (a.rank !== b.rank) return a.rank < b.rank ? -1 : 1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  if (a.id !== b.id) return a.id < b.id ? -1 : 1;
  return 0;
}

/**
 * Board state after a realtime INSERT/UPDATE: a subtask is ignored while
 * subtasks are hidden (`includeSubtasks` false), so it never leaks in.
 */
export function upsertCard(
  prev: Map<string, TicketCardData>,
  card: TicketCardData,
  includeSubtasks: boolean,
): Map<string, TicketCardData> {
  if (card.type === "subtask" && !includeSubtasks) return prev;
  const next = new Map(prev);
  next.set(card.id, card);
  return next;
}

export type BoardStatus = {
  id: string;
  key: string;
  name: string | null;
  category: StatusCategory;
};

export type BoardColumnData = {
  status: BoardStatus;
  cards: TicketCardData[];
  /** Total cards in the column (done columns are capped). */
  total: number;
};

export const DONE_PAGE_SIZE = 50;
const PAGE = 1000; // PostgREST max_rows (supabase/config.toml)

type Db = SupabaseClient<Database>;

/** Every card of the project outside `done` columns, in pages of max_rows. */
async function openCards(
  db: Db,
  projectId: string,
  includeSubtasks: boolean,
): Promise<CardRow[]> {
  const out: CardRow[] = [];
  for (let from = 0; ; from += PAGE) {
    let query = db
      .from("ticket_cards")
      .select(CARD_COLUMNS)
      .eq("project_id", projectId)
      .neq("status_category", "done");
    if (!includeSubtasks) query = query.neq("type", "subtask");
    const { data, error } = await query
      .order("rank")
      .order("created_at")
      .order("id")
      .range(from, from + PAGE - 1);
    if (error) throw error;
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) return out;
  }
}

/**
 * design §10 board data: all open cards, and for each done-category column
 * the `doneLimit` most recently updated cards plus the column total.
 * Subtasks are left out unless `includeSubtasks` (board toggle).
 */
export async function fetchBoardColumns(
  db: Db,
  projectId: string,
  statuses: BoardStatus[],
  doneLimit: number,
  includeSubtasks: boolean,
): Promise<BoardColumnData[]> {
  const doneStatuses = statuses.filter((s) => s.category === "done");
  const [open, ...done] = await Promise.all([
    openCards(db, projectId, includeSubtasks),
    ...doneStatuses.map(async (status) => {
      let query = db
        .from("ticket_cards")
        .select(CARD_COLUMNS, { count: "exact" })
        .eq("project_id", projectId)
        .eq("status_id", status.id);
      if (!includeSubtasks) query = query.neq("type", "subtask");
      const { data, error, count } = await query
        .order("updated_at", { ascending: false })
        .limit(doneLimit);
      if (error) throw error;
      return { statusId: status.id, rows: data ?? [], count: count ?? 0 };
    }),
  ]);
  const byStatus = new Map<string, TicketCardData[]>();
  for (const row of open) {
    const card = toCard(row);
    const list = byStatus.get(card.statusId) ?? [];
    list.push(card);
    byStatus.set(card.statusId, list);
  }
  const doneTotals = new Map<string, number>();
  for (const column of done) {
    byStatus.set(column.statusId, column.rows.map(toCard).sort(compareCards));
    doneTotals.set(column.statusId, column.count);
  }
  return statuses.map((status) => {
    const cards = byStatus.get(status.id) ?? [];
    return {
      status,
      cards,
      total: doneTotals.get(status.id) ?? cards.length,
    };
  });
}

export async function fetchCard(
  db: Db,
  id: string,
): Promise<TicketCardData | null> {
  const { data, error } = await db
    .from("ticket_cards")
    .select(CARD_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  return data ? toCard(data) : null;
}
