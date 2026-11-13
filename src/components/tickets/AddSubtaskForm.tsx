"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useRouter } from "@/i18n/navigation";
import { createTicket } from "@/server/actions/tickets";
import { AssigneePicker, type PersonOption } from "./AssigneePicker";

/** Inline "add subtask" on a bug/task/story detail: title and optional assignee. */
export function AddSubtaskForm({
  orgId,
  projectId,
  parentId,
  people,
}: {
  orgId: string;
  projectId: string;
  parentId: string;
  people: PersonOption[];
}) {
  const t = useTranslations("tickets.subtasks");
  const tAll = useTranslations();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [assigneeId, setAssigneeId] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = title.trim();
    if (!value) return;
    startTransition(async () => {
      const result = await createTicket({
        orgId,
        projectId,
        type: "subtask",
        title: value,
        priority: "medium",
        assigneeId,
        parentId,
        dueDate: null,
        labels: [],
      });
      if (result.ok) {
        toast.success(t("added", { key: result.data.key }));
        setTitle("");
        setAssigneeId(null);
        router.refresh();
        return;
      }
      const fieldKey = Object.values(result.error.fieldErrors ?? {})[0]?.[0];
      const key = fieldKey?.key ?? result.error.messageKey;
      toast.error(
        tAll.has(key)
          ? tAll(key, fieldKey?.values)
          : tAll("errors.internal_error"),
      );
    });
  }

  if (!open) {
    return (
      <Button
        variant="ghost"
        size="sm"
        className="justify-self-start"
        onClick={() => setOpen(true)}
        data-testid="add-subtask"
      >
        <Plus className="size-4" />
        {t("add")}
      </Button>
    );
  }

  return (
    <form
      onSubmit={submit}
      className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_14rem_auto_auto]"
      data-testid="add-subtask-form"
    >
      <Input
        autoFocus
        value={title}
        maxLength={255}
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
        placeholder={t("titlePlaceholder")}
        aria-label={t("titlePlaceholder")}
        data-testid="subtask-title"
      />
      <AssigneePicker
        people={people}
        value={assigneeId}
        onChange={setAssigneeId}
      />
      <Button
        type="submit"
        size="sm"
        className="h-9"
        disabled={pending || !title.trim()}
        data-testid="subtask-submit"
      >
        {t("create")}
      </Button>
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="h-9"
        onClick={() => setOpen(false)}
      >
        {tAll("common.cancel")}
      </Button>
    </form>
  );
}
