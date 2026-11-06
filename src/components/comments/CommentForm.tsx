"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { useActionRunner } from "@/components/forms/use-action-runner";
import { MarkdownEditor } from "@/components/markdown/MarkdownEditor";
import { Button } from "@/components/ui/button";
import { createComment } from "@/server/actions/comments";

export function CommentForm({
  orgId,
  ticketId,
}: {
  orgId: string;
  ticketId: string;
}) {
  const t = useTranslations("comments");
  const { pending, run } = useActionRunner();
  const [body, setBody] = useState("");

  return (
    <form
      className="grid gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (body.trim() === "") return;
        run(() => createComment({ orgId, ticketId, body }), {
          onSuccess: () => setBody(""),
        });
      }}
      data-testid="comment-form"
    >
      <MarkdownEditor
        value={body}
        onChange={setBody}
        rows={3}
        maxLength={20_000}
        placeholder={t("placeholder")}
        aria-label={t("placeholder")}
        data-testid="comment-input"
      />
      <div className="flex justify-end">
        <Button
          type="submit"
          size="sm"
          disabled={pending || body.trim() === ""}
          data-testid="comment-submit"
        >
          {pending ? t("sending") : t("submit")}
        </Button>
      </div>
    </form>
  );
}
