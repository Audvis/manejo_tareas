import "server-only";
import { cache } from "react";
import type { OrgRole, StatusCategory } from "@/lib/domain/enums";
import { createClient } from "@/lib/supabase/server";
import {
  getProjectByKey as getProjectByKeyService,
  listProjects as listProjectsService,
  type ProjectRow,
} from "@/server/services/projects";

const userCtx = (orgId: string) => ({ orgId, actorKind: "user" as const });

export const listProjects = cache(
  async (orgId: string, includeArchived = false): Promise<ProjectRow[]> => {
    const supabase = await createClient();
    return listProjectsService(supabase, userCtx(orgId), { includeArchived });
  },
);

export const getProjectByKey = cache(
  async (orgId: string, key: string): Promise<ProjectRow | null> => {
    const supabase = await createClient();
    return getProjectByKeyService(supabase, userCtx(orgId), key);
  },
);

export type MemberOption = {
  id: string;
  displayName: string;
  email: string;
  avatarUrl: string | null;
  role: OrgRole;
};

/** Members of the org for assignee pickers, by display name. */
export const listMembers = cache(
  async (orgId: string): Promise<MemberOption[]> => {
    const supabase = await createClient();
    const { data } = await supabase
      .from("organization_members")
      .select(
        "role, profile:profiles!organization_members_user_id_fkey(id, display_name, email, avatar_url)",
      )
      .eq("organization_id", orgId);
    return (data ?? [])
      .filter((row) => row.profile)
      .map((row) => ({
        id: row.profile!.id,
        displayName: row.profile!.display_name,
        email: row.profile!.email,
        avatarUrl: row.profile!.avatar_url,
        role: row.role,
      }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  },
);

/**
 * Open (not done) ticket count per project, using HEAD count queries.
 * Subtasks are excluded, like on the default board.
 */
export async function countOpenTickets(
  projectIds: string[],
): Promise<Map<string, number>> {
  const supabase = await createClient();
  const entries = await Promise.all(
    projectIds.map(async (id) => {
      const { count } = await supabase
        .from("tickets")
        .select("id", { count: "exact", head: true })
        .eq("project_id", id)
        .neq("type", "subtask")
        .neq("status_category", "done");
      return [id, count ?? 0] as const;
    }),
  );
  return new Map(entries);
}

export type ProjectStatusRow = {
  id: string;
  key: string;
  name: string | null;
  category: StatusCategory;
  isInitial: boolean;
  /** All tickets in the status, subtasks included. */
  ticketCount: number;
};

/** Project settings: statuses in board order with their ticket counts. */
export async function listProjectStatuses(
  projectId: string,
): Promise<ProjectStatusRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_statuses")
    .select("id, key, name, category, is_initial")
    .eq("project_id", projectId)
    .order("position")
    .order("created_at");
  if (error) throw error;
  return Promise.all(
    (data ?? []).map(async (s) => {
      const { count } = await supabase
        .from("tickets")
        .select("id", { count: "exact", head: true })
        .eq("project_id", projectId)
        .eq("status_id", s.id);
      return {
        id: s.id,
        key: s.key,
        name: s.name,
        category: s.category,
        isInitial: s.is_initial,
        ticketCount: count ?? 0,
      };
    }),
  );
}
