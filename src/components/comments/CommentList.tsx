"use client";

import { useTranslations } from "next-intl";
import type { CommentView } from "@/server/services/comments";
import { CommentForm } from "./CommentForm";
import { CommentItem, SystemCommentItem } from "./CommentItem";

/** COL-1: comments thread with the composer for members. */
export function CommentList({
  comments,
  orgId,
  ticketId,
  currentUserId,
  canWrite,
  isAdmin,
}: {
  comments: CommentView[];
  orgId: string;
  ticketId: string;
  currentUserId: string;
  canWrite: boolean;
  isAdmin: boolean;
}) {
  const t = useTranslations("comments");
  return (
    <div className="grid gap-4" data-testid="comments">
      {comments.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="grid gap-4">
          {comments.map((comment) => {
            if (comment.kind === "system") {
              return <SystemCommentItem key={comment.id} comment={comment} />;
            }
            const own = comment.author?.id === currentUserId;
            return (
              <CommentItem
                key={comment.id}
                comment={comment}
                orgId={orgId}
                canEdit={canWrite && own}
                canDelete={canWrite && (own || isAdmin)}
              />
            );
          })}
        </ul>
      )}
      {canWrite ? <CommentForm orgId={orgId} ticketId={ticketId} /> : null}
    </div>
  );
}
