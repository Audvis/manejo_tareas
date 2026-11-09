import "server-only";
import type { CommentKind, PrincipalKind } from "@/lib/domain/enums";
import type { TablesInsert } from "@/lib/supabase/database.types";
import { AppError, toAppError } from "@/server/db/errors";
import type { Db, ServiceCtx } from "./types";

// design §4.4 COL-1: comments are plain inserts; the prepare_comment trigger
// forces the author (auth.uid() for users) and RLS decides who may edit or
// delete. Shared with MCP add_comment (FEAT-005) through `Db`.

export type CommentAuthor = {
  id: string;
  kind: PrincipalKind;
  displayName: string;
  avatarUrl: string | null;
};

export type CommentView = {
  id: string;
  kind: CommentKind;
  body: string;
  systemKind: string | null;
  metadata: Record<string, string | number>;
  editedAt: string | null;
  createdAt: string;
  author: CommentAuthor | null;
};

function primitives(value: unknown): Record<string, string | number> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }
  const out: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(value)) {
    if (typeof v === "string" || typeof v === "number") out[k] = v;
  }
  return out;
}

export async function listComments(
  db: Db,
  ctx: ServiceCtx,
  ticketId: string,
): Promise<CommentView[]> {
  const { data, error } = await db
    .from("comments")
    .select(
      "id, kind, body, system_kind, metadata, edited_at, created_at, author:principals(id, kind, display_name)",
    )
    .eq("organization_id", ctx.orgId)
    .eq("ticket_id", ticketId)
    .order("created_at")
    .limit(500);
  if (error) throw toAppError(error);
  const rows = data ?? [];

  const userIds = [
    ...new Set(
      rows
        .map((r) => r.author)
        .filter((a) => a?.kind === "user")
        .map((a) => a!.id),
    ),
  ];
  const avatars = new Map<string, string | null>();
  if (userIds.length > 0) {
    const { data: profiles } = await db
      .from("profiles")
      .select("id, avatar_url")
      .in("id", userIds);
    for (const p of profiles ?? []) avatars.set(p.id, p.avatar_url);
  }

  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    body: r.body,
    systemKind: r.system_kind,
    metadata: primitives(r.metadata),
    editedAt: r.edited_at,
    createdAt: r.created_at,
    author: r.author
      ? {
          id: r.author.id,
          kind: r.author.kind,
          displayName: r.author.display_name,
          avatarUrl: avatars.get(r.author.id) ?? null,
        }
      : null,
  }));
}

export async function createComment(
  db: Db,
  ctx: ServiceCtx,
  input: { ticketId: string; body: string },
): Promise<{ id: string; created_at: string }> {
  // Service-role callers (MCP) attribute the comment to their principal; for
  // users the prepare_comment trigger forces author_id = auth.uid().
  const row = {
    organization_id: ctx.orgId,
    ticket_id: input.ticketId,
    body: input.body,
    ...(ctx.actorId ? { author_id: ctx.actorId } : {}),
  } as TablesInsert<"comments">;
  const { data, error } = await db
    .from("comments")
    .insert(row)
    .select("id, created_at")
    .single();
  if (error) throw toAppError(error);
  return data;
}

/** Own comments only (RLS: author and kind = 'user'); 0 rows → forbidden. */
export async function editComment(
  db: Db,
  ctx: ServiceCtx,
  input: { commentId: string; body: string },
): Promise<void> {
  const { data, error } = await db
    .from("comments")
    .update({ body: input.body })
    .eq("organization_id", ctx.orgId)
    .eq("id", input.commentId)
    .select("id");
  if (error) throw toAppError(error);
  if (!data || data.length === 0) throw new AppError("forbidden");
}

/** Own comments, or any comment for admins (RLS); 0 rows → forbidden. */
export async function deleteComment(
  db: Db,
  ctx: ServiceCtx,
  commentId: string,
): Promise<void> {
  const { data, error } = await db
    .from("comments")
    .delete()
    .eq("organization_id", ctx.orgId)
    .eq("id", commentId)
    .select("id");
  if (error) throw toAppError(error);
  if (!data || data.length === 0) throw new AppError("forbidden");
}
