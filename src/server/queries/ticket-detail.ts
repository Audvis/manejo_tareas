import "server-only";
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
import { listMembers, type MemberOption } from "./projects";
import {
  getTicketByKey,
  listEpics,
  listLabels,
  type LabelRef,
  type TicketDetailData,
  type TicketRef,
} from "./tickets";

export type TicketDetailBundle = {
  ticket: TicketDetailData;
  members: MemberOption[];
  epics: TicketRef[];
  labels: LabelRef[];
  comments: CommentView[];
  attachments: AttachmentView[];
  activity: ActivityEntry[];
  errors: TicketErrors;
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
  const [members, epics, labels, comments, attachments, activity, errors] =
    await Promise.all([
      listMembers(ctx.org.id),
      listEpics(ticket.project.id, ticket.id),
      listLabels(ctx.org.id),
      listComments(supabase, orgCtx, ticket.id),
      listAttachments(ctx.org.id, ticket.id),
      listActivity(ctx.org.id, ticket.id),
      getTicketErrors(ctx.org.id, ticket.id),
    ]);
  return {
    ticket,
    members,
    epics,
    labels,
    comments,
    attachments,
    activity,
    errors,
    currentUserId: user.id,
  };
}
