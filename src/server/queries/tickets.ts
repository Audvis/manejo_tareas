import "server-only";
import { cache } from "react";
import type {
  PrincipalKind,
  StatusCategory,
  TicketPriority,
  TicketSource,
  TicketType,
} from "@/lib/domain/enums";
import { toPrefixTsQuery } from "@/lib/domain/search";
import { canHaveSubtasks, SUBTASK_PARENT_TYPES } from "@/lib/domain/subtasks";
import { TICKET_KEY_REGEX } from "@/lib/domain/ticket-key";
import { createClient } from "@/lib/supabase/server";
import { toAppError } from "@/server/db/errors";

export type LabelRef = { id: string; name: string; color: string | null };
export type TicketRef = {
  id: string;
  key: string;
  title: string;
  type: TicketType;
};
export type ChildTicket = TicketRef & {
  priority: TicketPriority;
  statusKey: string;
  statusCategory: StatusCategory;
  assigneeName: string | null;
};

export type TicketDetailData = {
  id: string;
  key: string;
  number: number;
  type: TicketType;
  title: string;
  description: string | null;
  priority: TicketPriority;
  source: TicketSource;
  dueDate: string | null;
  createdAt: string;
  updatedAt: string;
  assigneeId: string | null;
  parentId: string | null;
  project: { id: string; key: string; name: string; archivedAt: string | null };
  status: { key: string; name: string | null; category: StatusCategory };
  assignee: {
    id: string;
    displayName: string;
    avatarUrl: string | null;
  } | null;
  reporter: { id: string; kind: PrincipalKind; displayName: string } | null;
  labels: LabelRef[];
  parent: TicketRef | null;
  parentEpic: { id: string; key: string } | null;
  /** Epic children for an epic, subtasks for a bug/task/story. */
  children: ChildTicket[];
};

function asLabels(value: unknown): LabelRef[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter(
      (l): l is LabelRef =>
        typeof l === "object" && l !== null && typeof l.id === "string",
    )
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Everything the ticket detail page shows, or null (→ notFound). */
export const getTicketByKey = cache(
  async (orgId: string, key: string): Promise<TicketDetailData | null> => {
    const supabase = await createClient();
    const { data: t } = await supabase
      .from("tickets")
      .select(
        "id, project_id, key, number, type, title, description, status_id, priority, assignee_id, reporter_id, parent_id, due_date, source, created_at, updated_at",
      )
      .eq("organization_id", orgId)
      .eq("key", key)
      .maybeSingle();
    if (!t) return null;

    const [project, status, assignee, reporter, card, parent, children] =
      await Promise.all([
        supabase
          .from("projects")
          .select("id, key, name, archived_at")
          .eq("id", t.project_id)
          .single(),
        supabase
          .from("project_statuses")
          .select("key, name, category")
          .eq("id", t.status_id)
          .single(),
        t.assignee_id
          ? supabase
              .from("profiles")
              .select("id, display_name, avatar_url")
              .eq("id", t.assignee_id)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        supabase
          .from("principals")
          .select("id, kind, display_name")
          .eq("id", t.reporter_id)
          .maybeSingle(),
        supabase
          .from("ticket_cards")
          .select("labels")
          .eq("id", t.id)
          .maybeSingle(),
        t.parent_id
          ? supabase
              .from("ticket_cards")
              .select("id, key, title, type, parent_id, parent_key")
              .eq("id", t.parent_id)
              .maybeSingle()
          : Promise.resolve({ data: null }),
        // Epic children, or the subtasks of a bug/task/story.
        t.type === "epic" || canHaveSubtasks(t.type)
          ? supabase
              .from("ticket_cards")
              .select(
                "id, key, title, type, priority, status_key, status_category, assignee_display_name",
              )
              .eq("parent_id", t.id)
              .order("number")
          : Promise.resolve({ data: [] }),
      ]);
    if (!project.data || !status.data) return null;
    const parentRow = parent.data;

    return {
      id: t.id,
      key: t.key,
      number: t.number,
      type: t.type,
      title: t.title,
      description: t.description,
      priority: t.priority,
      source: t.source,
      dueDate: t.due_date,
      createdAt: t.created_at,
      updatedAt: t.updated_at,
      assigneeId: t.assignee_id,
      parentId: t.parent_id,
      project: {
        id: project.data.id,
        key: project.data.key,
        name: project.data.name,
        archivedAt: project.data.archived_at,
      },
      status: status.data,
      assignee: assignee.data
        ? {
            id: assignee.data.id,
            displayName: assignee.data.display_name,
            avatarUrl: assignee.data.avatar_url,
          }
        : null,
      reporter: reporter.data
        ? {
            id: reporter.data.id,
            kind: reporter.data.kind,
            displayName: reporter.data.display_name,
          }
        : null,
      labels: asLabels(card.data?.labels),
      parent: parentRow
        ? {
            id: parentRow.id!,
            key: parentRow.key!,
            title: parentRow.title!,
            type: parentRow.type!,
          }
        : null,
      // A subtask's breadcrumb also shows the parent's epic.
      parentEpic:
        parentRow?.parent_id && parentRow.parent_key
          ? { id: parentRow.parent_id, key: parentRow.parent_key }
          : null,
      children: (children.data ?? []).map((c) => ({
        id: c.id,
        key: c.key,
        title: c.title,
        type: c.type,
        priority: c.priority,
        statusKey: c.status_key,
        statusCategory: c.status_category,
        assigneeName: c.assignee_display_name,
      })),
    };
  },
);

/**
 * Parent picker options of a project (excluding `exceptId`): epics (parents
 * of bug/task/story) and bug/task/story tickets (parents of subtasks).
 */
export const listParentOptions = cache(
  async (
    projectId: string,
    exceptId?: string,
    currentParentId?: string | null,
  ): Promise<TicketRef[]> => {
    const supabase = await createClient();
    const query = (types: TicketType[], limit: number) => {
      let q = supabase
        .from("tickets")
        .select("id, key, title, type")
        .eq("project_id", projectId)
        .in("type", types)
        .order("number", { ascending: false })
        .limit(limit);
      if (exceptId) q = q.neq("id", exceptId);
      return q;
    };
    const [epics, parents] = await Promise.all([
      query(["epic"], 200),
      query([...SUBTASK_PARENT_TYPES], 300),
    ]);
    const options = [...(epics.data ?? []), ...(parents.data ?? [])];
    // The current parent may be older than the newest 200/300: always offer
    // it, so the Parent field shows it.
    if (currentParentId && !options.some((o) => o.id === currentParentId)) {
      const { data: current } = await supabase
        .from("tickets")
        .select("id, key, title, type")
        .eq("project_id", projectId)
        .eq("id", currentParentId)
        .maybeSingle();
      if (current) options.push(current);
    }
    return options;
  },
);

/**
 * Server-side search for the subtask parent picker: bug/task/story tickets
 * of the project whose key or text matches `q` (any age), newest first.
 */
export async function searchSubtaskParents(input: {
  orgId: string;
  projectId: string;
  q: string;
  exceptId?: string | null;
  limit?: number;
}): Promise<TicketRef[]> {
  const tsquery = toPrefixTsQuery(input.q);
  const upper = input.q.trim().toUpperCase();
  const key = TICKET_KEY_REGEX.test(upper) ? upper : null;
  if (!tsquery && !key) return [];
  const supabase = await createClient();
  const limit = input.limit ?? 20;
  const base = () => {
    let q = supabase
      .from("tickets")
      .select("id, key, title, type")
      .eq("organization_id", input.orgId)
      .eq("project_id", input.projectId)
      .in("type", [...SUBTASK_PARENT_TYPES]);
    if (input.exceptId) q = q.neq("id", input.exceptId);
    return q;
  };
  // An exact key goes first: "OPS-3" also prefix-matches OPS-30, OPS-300…
  const [exact, text] = await Promise.all([
    key ? base().eq("key", key).maybeSingle() : Promise.resolve(null),
    tsquery
      ? base()
          .textSearch("search_vector", tsquery, { config: "simple" })
          .order("number", { ascending: false })
          .limit(limit)
      : Promise.resolve(null),
  ]);
  if (exact?.error) throw toAppError(exact.error);
  if (text?.error) throw toAppError(text.error);
  const first = exact?.data ? [exact.data] : [];
  const rest = (text?.data ?? []).filter((t) => t.id !== exact?.data?.id);
  return [...first, ...rest].slice(0, limit);
}

/** Org labels for the label picker. */
export const listLabels = cache(async (orgId: string): Promise<LabelRef[]> => {
  const supabase = await createClient();
  const { data } = await supabase
    .from("labels")
    .select("id, name, color")
    .eq("organization_id", orgId)
    .order("name")
    .limit(500);
  return data ?? [];
});

export type RecentTicket = TicketRef & {
  priority: TicketPriority;
  statusKey: string;
  statusCategory: StatusCategory;
};

/** The most recently updated tickets of each project (projects page). */
export async function listRecentTickets(
  projectIds: string[],
  perProject = 5,
): Promise<Record<string, RecentTicket[]>> {
  const supabase = await createClient();
  const entries = await Promise.all(
    projectIds.map(async (projectId) => {
      const { data } = await supabase
        .from("ticket_cards")
        .select("id, key, title, type, priority, status_key, status_category")
        .eq("project_id", projectId)
        .order("updated_at", { ascending: false })
        .limit(perProject);
      const rows: RecentTicket[] = (data ?? []).map((r) => ({
        id: r.id,
        key: r.key,
        title: r.title,
        type: r.type,
        priority: r.priority,
        statusKey: r.status_key,
        statusCategory: r.status_category,
      }));
      return [projectId, rows] as const;
    }),
  );
  return Object.fromEntries(entries);
}

/** Parent picker options per project for the create dialog (open projects only). */
export async function listParentOptionsByProject(
  projectIds: string[],
): Promise<Record<string, TicketRef[]>> {
  if (projectIds.length === 0) return {};
  const supabase = await createClient();
  const query = (types: TicketType[], limit: number) =>
    supabase
      .from("tickets")
      .select("id, key, title, type, project_id")
      .in("project_id", projectIds)
      .in("type", types)
      .order("number", { ascending: false })
      .limit(limit);
  const [epics, parents] = await Promise.all([
    query(["epic"], 500),
    query([...SUBTASK_PARENT_TYPES], 1000),
  ]);
  const out: Record<string, TicketRef[]> = {};
  for (const row of [...(epics.data ?? []), ...(parents.data ?? [])]) {
    (out[row.project_id] ??= []).push({
      id: row.id,
      key: row.key,
      title: row.title,
      type: row.type,
    });
  }
  return out;
}
