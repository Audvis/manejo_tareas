import "server-only";
import type { OrgRole } from "@/lib/domain/enums";
import type { TablesInsert } from "@/lib/supabase/database.types";
import { AppError, toAppError } from "@/server/db/errors";
import type { Db, ServiceCtx } from "./types";

// design §6.2 ORG-4/5, MT-4: membership writes with the user client. RLS and
// the protect_last_owner trigger are authoritative (last_owner, forbidden).

export async function changeMemberRole(
  db: Db,
  ctx: ServiceCtx,
  userId: string,
  role: OrgRole,
): Promise<void> {
  const { data, error } = await db
    .from("organization_members")
    .update({ role })
    .eq("organization_id", ctx.orgId)
    .eq("user_id", userId)
    .select("user_id");
  if (error) throw toAppError(error);
  if (!data || data.length === 0) throw new AppError("forbidden");
}

/** Removes a member (admins) or the caller themself (leave). */
export async function removeMember(
  db: Db,
  ctx: ServiceCtx,
  userId: string,
): Promise<void> {
  const { data, error } = await db
    .from("organization_members")
    .delete()
    .eq("organization_id", ctx.orgId)
    .eq("user_id", userId)
    .select("user_id");
  if (error) throw toAppError(error);
  if (!data || data.length === 0) throw new AppError("forbidden");
}

export async function transferOwnership(
  db: Db,
  ctx: ServiceCtx,
  userId: string,
): Promise<void> {
  const { error } = await db.rpc("transfer_ownership", {
    p_org: ctx.orgId,
    p_user: userId,
  });
  if (error) throw toAppError(error);
}

export type InvitationView = {
  id: string;
  email: string;
  role: OrgRole;
  token: string;
  expiresAt: string;
  createdAt: string;
};

/** Live invitations (not accepted, not revoked); expired ones included. */
export async function listInvitations(
  db: Db,
  ctx: ServiceCtx,
): Promise<InvitationView[]> {
  const { data, error } = await db
    .from("invitations")
    .select("id, email, role, token, expires_at, created_at")
    .eq("organization_id", ctx.orgId)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .order("created_at", { ascending: false });
  if (error) throw toAppError(error);
  return (data ?? []).map((i) => ({
    id: i.id,
    email: i.email,
    role: i.role,
    token: i.token,
    expiresAt: i.expires_at,
    createdAt: i.created_at,
  }));
}

export async function createInvitation(
  db: Db,
  ctx: ServiceCtx,
  input: { email: string; role: Exclude<OrgRole, "owner"> },
): Promise<{ id: string; token: string }> {
  // token, invited_by and expires_at are set by the prepare_invitation trigger.
  const row = {
    organization_id: ctx.orgId,
    email: input.email,
    role: input.role,
  } as TablesInsert<"invitations">;
  const { data, error } = await db
    .from("invitations")
    .insert(row)
    .select("id, token")
    .single();
  if (error) throw toAppError(error);
  return data;
}

export async function revokeInvitation(
  db: Db,
  ctx: ServiceCtx,
  invitationId: string,
): Promise<void> {
  const { data, error } = await db
    .from("invitations")
    .update({ revoked_at: new Date().toISOString() })
    .eq("organization_id", ctx.orgId)
    .eq("id", invitationId)
    .is("revoked_at", null)
    .is("accepted_at", null)
    .select("id");
  if (error) throw toAppError(error);
  if (!data || data.length === 0) throw new AppError("not_found");
}
