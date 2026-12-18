import "server-only";
import type { BoardStatus } from "@/lib/board/cards";
import { parseTicketKey } from "@/lib/domain/ticket-key";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/server/auth/session";
import { listComments, type CommentView } from "@/server/services/comments";
import {
  listActivity,
  listAttachments,
  type ActivityEntry,
  type AttachmentView,
} from "./collaboration";
import { getTicketErrors, type TicketErrors } from "./errors";
import type { OrgContext } from "./org";
import { listStatuses } from "./board";
import { listMembers, type MemberOption } from "./projects";
import {
  getTicketByKey,
  listParentOptions,
  listLabels,
  type LabelRef,
  type TicketDetailData,
  type TicketRef,
} from "./tickets";

export type TicketDetailBundle = {
  ticket: TicketDetailData;
  members: MemberOption[];
  /** Parent picker options (epics and subtask parents). */
  parentOptions: TicketRef[];
  statuses: BoardStatus[];
  labels: LabelRef[];
  comments: CommentView[];
  attachments: AttachmentView[];
  activity: ActivityEntry[];
  errors: TicketErrors;
  /** People watching the ticket, and whether you are one of them. */
  watchers: { count: number; watching: boolean };
  currentUserId: string;
};

/** Everything the ticket detail shows (page and sheet), or null → 404. */
export async function loadTicketDetail(
  ctx: OrgContext,
  rawKey: string,
): Promise<TicketDetailBundle | null> {
  const key = parseTicketKey(rawKey);
  if (!key) return null;
  const [ticket, user] = await Promise.all([
    getTicketByKey(ctx.org.id, key),
    getUser(),
  ]);
  if (!ticket || !user) return null;
  const supabase = await createClient();
  const orgCtx = { orgId: ctx.org.id, actorKind: "user" as const };
  const [
    members,
    parentOptions,
    statuses,
    labels,
    comments,
    attachments,
    activity,
    errors,
    watchers,
  ] = await Promise.all([
    listMembers(ctx.org.id),
    listParentOptions(ticket.project.id, ticket.id, ticket.parentId),
    listStatuses(ticket.project.id),
    listLabels(ctx.org.id),
    listComments(supabase, orgCtx, ticket.id),
    listAttachments(ctx.org.id, ticket.id),
    listActivity(ctx.org.id, ticket.id),
    getTicketErrors(ctx.org.id, ticket.id),
    supabase
      .from("ticket_watchers")
      .select("user_id")
      .eq("ticket_id", ticket.id),
  ]);
  const watcherIds = (watchers.data ?? []).map((w) => w.user_id);
  return {
    ticket,
    members,
    parentOptions,
    statuses,
    labels,
    comments,
    attachments,
    activity,
    errors,
    watchers: {
      count: watcherIds.length,
      watching: watcherIds.includes(user.id),
    },
    currentUserId: user.id,
  };
}
