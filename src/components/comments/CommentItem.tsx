"use client";

import { Bot, Pencil, Siren, Trash2 } from "lucide-react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { useState } from "react";
import { useActionRunner } from "@/components/forms/use-action-runner";
import { Markdown } from "@/components/markdown/Markdown";
import { MarkdownEditor } from "@/components/markdown/MarkdownEditor";
import { UserAvatar } from "@/components/shell/UserAvatar";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { bareName } from "@/lib/domain/principal";
import { deleteComment, editComment } from "@/server/actions/comments";
import type { CommentAuthor, CommentView } from "@/server/services/comments";

export function useAuthorLabel() {
  const t = useTranslations("tickets.principal");
  return (author: CommentAuthor | null) => {
    if (!author) return t("system");
    const name = bareName(author.kind, author.displayName);
    return author.kind === "user" ? name : `${t(author.kind)}: ${name}`;
  };
}

function RelativeTime({ iso }: { iso: string }) {
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const date = new Date(iso);
  return (
    <time
      dateTime={iso}
      title={format.dateTime(date, { dateStyle: "medium", timeStyle: "short" })}
      // Relative text depends on "now", which differs between SSR and hydration.
      suppressHydrationWarning
    >
      {format.relativeTime(date, now)}
    </time>
  );
}

/** Integration comments render from comments.system.<system_kind> + metadata. */
export function SystemCommentItem({ comment }: { comment: CommentView }) {
  const t = useTranslations("comments");
  const authorLabel = useAuthorLabel();
  const source = authorLabel(comment.author);
  const key = `system.${comment.systemKind}`;
  const values = {
    countSinceLast: 0,
    total: 0,
    ...comment.metadata,
    source,
  };
  return (
    <li
      className="flex items-start gap-3 rounded-md border border-dashed bg-muted/40 px-3 py-2 text-sm"
      data-testid="system-comment"
    >
      <Siren aria-hidden className="mt-0.5 size-4 shrink-0 text-red-500" />
      <div className="grid gap-0.5">
        <p>{t.has(key) ? t(key, values) : comment.body}</p>
        <p className="text-xs text-muted-foreground">
          {source} · <RelativeTime iso={comment.createdAt} />
        </p>
      </div>
    </li>
  );
}

export function CommentItem({
  comment,
  orgId,
  canEdit,
  canDelete,
}: {
  comment: CommentView;
  orgId: string;
  canEdit: boolean;
  canDelete: boolean;
}) {
  const t = useTranslations("comments");
  const tCommon = useTranslations("common");
  const authorLabel = useAuthorLabel();
  const { pending, run } = useActionRunner();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(comment.body);
  const author = comment.author;

  return (
    <li
      className="flex gap-3"
      data-testid="comment"
      data-comment-id={comment.id}
    >
      {author && author.kind === "user" ? (
        <UserAvatar name={author.displayName} url={author.avatarUrl} />
      ) : (
        <span className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-muted">
          <Bot aria-hidden className="size-4" />
        </span>
      )}
      <div className="grid min-w-0 flex-1 gap-1">
        <div className="flex flex-wrap items-center gap-x-2 text-sm">
          <span className="font-medium">{authorLabel(author)}</span>
          <span className="text-xs text-muted-foreground">
            <RelativeTime iso={comment.createdAt} />
          </span>
          {comment.editedAt ? (
            <span
              className="text-xs text-muted-foreground"
              data-testid="comment-edited"
            >
              {t("edited")}
            </span>
          ) : null}
          {!editing && (canEdit || canDelete) ? (
            <span className="ml-auto flex gap-1">
              {canEdit ? (
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-7"
                  aria-label={t("editAction")}
                  onClick={() => {
                    setDraft(comment.body);
                    setEditing(true);
                  }}
                  data-testid="comment-edit"
                >
                  <Pencil className="size-3.5" />
                </Button>
              ) : null}
              {canDelete ? (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7 text-destructive"
                      aria-label={t("deleteAction")}
                      data-testid="comment-delete"
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t("deleteTitle")}</AlertDialogTitle>
                      <AlertDialogDescription>
                        {t("deleteDescription")}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
                      <AlertDialogAction
                        className="bg-destructive text-white hover:bg-destructive/90"
                        disabled={pending}
                        onClick={() =>
                          run(() =>
                            deleteComment({ orgId, commentId: comment.id }),
                          )
                        }
                        data-testid="comment-delete-confirm"
                      >
                        {tCommon("delete")}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              ) : null}
            </span>
          ) : null}
        </div>
        {editing ? (
          <div className="grid gap-2">
            <MarkdownEditor
              value={draft}
              onChange={setDraft}
              rows={4}
              autoFocus
              maxLength={20_000}
              data-testid="comment-edit-input"
            />
            <div className="flex gap-2">
              <Button
                size="sm"
                disabled={pending || draft.trim() === ""}
                onClick={() =>
                  run(
                    () =>
                      editComment({
                        orgId,
                        commentId: comment.id,
                        body: draft,
                      }),
                    { onSuccess: () => setEditing(false) },
                  )
                }
                data-testid="comment-edit-save"
              >
                {pending ? tCommon("saving") : tCommon("save")}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={pending}
                onClick={() => setEditing(false)}
              >
                {tCommon("cancel")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="rounded-md bg-muted/30 px-3 py-2">
            <Markdown source={comment.body} />
          </div>
        )}
      </div>
    </li>
  );
}
