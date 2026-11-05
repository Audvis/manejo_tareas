import "server-only";
import { AppError, toAppError } from "@/server/db/errors";
import type { Db, ServiceCtx } from "./types";

// Shared by the UI server actions and (FEAT-005) MCP tools.

export type ProjectRow = {
  id: string;
  key: string;
  name: string;
  description: string | null;
  default_assignee_id: string | null;
  archived_at: string | null;
  created_at: string;
};

const PROJECT_COLUMNS =
  "id, key, name, description, default_assignee_id, archived_at, created_at";

export async function listProjects(
  db: Db,
  ctx: ServiceCtx,
  opts: { includeArchived?: boolean } = {},
): Promise<ProjectRow[]> {
  let query = db
    .from("projects")
    .select(PROJECT_COLUMNS)
    .eq("organization_id", ctx.orgId)
    .order("archived_at", { ascending: true, nullsFirst: true })
    .order("key");
  if (!opts.includeArchived) query = query.is("archived_at", null);
  const { data, error } = await query;
  if (error) throw toAppError(error);
  return data ?? [];
}

export async function getProjectByKey(
  db: Db,
  ctx: ServiceCtx,
  key: string,
): Promise<ProjectRow | null> {
  const { data, error } = await db
    .from("projects")
    .select(PROJECT_COLUMNS)
    .eq("organization_id", ctx.orgId)
    .eq("key", key)
    .maybeSingle();
  if (error) throw toAppError(error);
  return data;
}

export async function createProject(
  db: Db,
  ctx: ServiceCtx,
  input: { key: string; name: string; description?: string | null },
): Promise<ProjectRow> {
  const { data, error } = await db
    .from("projects")
    .insert({
      organization_id: ctx.orgId,
      key: input.key.toUpperCase(),
      name: input.name,
      description: input.description || null,
    })
    .select(PROJECT_COLUMNS)
    .single();
  if (error) throw toAppError(error);
  return data;
}

type ProjectPatch = {
  name?: string;
  description?: string | null;
  default_assignee_id?: string | null;
  archived_at?: string | null;
};

/** Zero rows on a visible project means the caller lacks the role (§5.1). */
export async function updateProject(
  db: Db,
  ctx: ServiceCtx,
  projectId: string,
  patch: ProjectPatch,
): Promise<ProjectRow> {
  const { data, error } = await db
    .from("projects")
    .update(patch)
    .eq("organization_id", ctx.orgId)
    .eq("id", projectId)
    .select(PROJECT_COLUMNS)
    .maybeSingle();
  if (error) throw toAppError(error);
  if (!data) throw new AppError("forbidden");
  return data;
}

export async function setProjectArchived(
  db: Db,
  ctx: ServiceCtx,
  projectId: string,
  archived: boolean,
): Promise<ProjectRow> {
  return updateProject(db, ctx, projectId, {
    archived_at: archived ? new Date().toISOString() : null,
  });
}
