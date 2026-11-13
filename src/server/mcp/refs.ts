import "server-only";
import { z } from "zod";
import type { StatusCategory } from "@/lib/domain/enums";
import { TICKET_KEY_REGEX } from "@/lib/domain/ticket-key";
import { toAppError } from "@/server/db/errors";
import { getProjectByKey, type ProjectRow } from "@/server/services/projects";
import { ToolError, type ToolCtx } from "./errors";

// design §7.3 shared input types and their resolution inside the token's
// org. Every lookup goes through ctx.db (scopedDb), so a ref from another
// org resolves to nothing and the tool answers not_found.

/** A ticket key (`OPS-7`, case-insensitive) or a ticket uuid. */
export const TicketRef = z
  .string()
  .min(1)
  .max(64)
  .describe('Ticket key such as "OPS-7" (case-insensitive) or ticket UUID.');

/** A member's user id or email address. */
export const MemberRef = z
  .string()
  .min(1)
  .max(254)
  .describe("Member user UUID or email address (see list_members).");

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

export type ResolvedTicket = {
  id: string;
  key: string;
  projectId: string;
  statusKey: string;
  statusCategory: StatusCategory;
};

export async function resolveTicket(
  ctx: ToolCtx,
  ref: string,
): Promise<ResolvedTicket> {
  const value = ref.trim();
  const key = value.toUpperCase();
  let query = ctx.db
    .from("ticket_cards")
    .select("id, key, project_id, status_key, status_category");
  if (isUuid(value)) query = query.eq("id", value.toLowerCase());
  else if (TICKET_KEY_REGEX.test(key)) query = query.eq("key", key);
  else throw new ToolError("not_found", { ticket: ref });
  const { data, error } = await query.maybeSingle();
  if (error) throw toAppError(error);
  if (!data) throw new ToolError("not_found", { ticket: ref });
  return {
    id: data.id!,
    key: data.key!,
    projectId: data.project_id!,
    statusKey: data.status_key!,
    statusCategory: data.status_category!,
  };
}

export async function resolveProject(
  ctx: ToolCtx,
  projectKey: string,
): Promise<ProjectRow> {
  const project = await getProjectByKey(ctx.db, ctx, projectKey.toUpperCase());
  if (!project) throw new ToolError("project_not_found", { projectKey });
  return project;
}

/** MemberRef → user id of a member of the token's org, else assignee_not_member. */
export async function resolveMember(
  ctx: ToolCtx,
  ref: string,
): Promise<string> {
  const value = ref.trim();
  if (isUuid(value)) {
    const { data, error } = await ctx.db
      .from("organization_members")
      .select("user_id")
      .eq("user_id", value.toLowerCase())
      .maybeSingle();
    if (error) throw toAppError(error);
    if (data) return data.user_id;
  } else if (value.includes("@")) {
    const { data, error } = await ctx.db
      .from("organization_members")
      .select("user_id, profiles!inner(email)")
      .eq("profiles.email", value.toLowerCase())
      .maybeSingle();
    if (error) throw toAppError(error);
    if (data) return data.user_id;
  }
  throw new ToolError("assignee_not_member", { assignee: ref });
}

export type ProjectStatus = {
  key: string;
  name: string | null;
  category: "todo" | "in_progress" | "done";
  position: number;
};

export async function projectStatuses(
  ctx: ToolCtx,
  projectId: string,
): Promise<ProjectStatus[]> {
  const { data, error } = await ctx.db
    .from("project_statuses")
    .select("key, name, category, position")
    .eq("project_id", projectId)
    .order("position");
  if (error) throw toAppError(error);
  return data ?? [];
}
