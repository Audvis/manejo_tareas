"use client";

import { Pencil, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  useState,
  useTransition,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { toast } from "sonner";
import { Markdown } from "@/components/markdown/Markdown";
import { MarkdownEditor } from "@/components/markdown/MarkdownEditor";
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
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useRouter } from "@/i18n/navigation";
import {
  TICKET_PRIORITIES,
  TICKET_TYPES,
  type TicketPriority,
  type TicketType,
} from "@/lib/domain/enums";
import type { BoardStatus } from "@/lib/board/cards";
import type { ActionResult } from "@/lib/domain/result";
import type { TicketPatch } from "@/lib/domain/schemas";
import { canHaveSubtasks, typeChangeAllowed } from "@/lib/domain/subtasks";
import { setTicketLabels } from "@/server/actions/labels";
import {
  deleteTicket,
  moveTicket,
  updateTicket,
} from "@/server/actions/tickets";
import { AssigneePicker, type PersonOption } from "./AssigneePicker";
import {
  ParentPicker,
  parentOptionsFor,
  type ParentOption,
} from "./ParentPicker";
import { LabelChip, LabelPicker, type LabelOption } from "./LabelPicker";
import { PriorityIcon } from "./PriorityIcon";
import { TicketTypeIcon } from "./TicketTypeIcon";

type TicketTarget = { orgId: string; ticketId: string };

/** Sends one action, toasts the translated error, refreshes the page on success. */
function useTicketMutation() {
  const t = useTranslations();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  function run<T>(
    action: () => Promise<ActionResult<T>>,
    onError?: () => void,
    onSuccess?: (data: T) => void,
  ) {
    startTransition(async () => {
      const result = await action();
      if (result.ok) {
        onSuccess?.(result.data);
        router.refresh();
        return;
      }
      const fieldKey = Object.values(result.error.fieldErrors ?? {})[0]?.[0];
      const key = fieldKey?.key ?? result.error.messageKey;
      toast.error(
        t.has(key) ? t(key, fieldKey?.values) : t("errors.internal_error"),
      );
      onError?.();
    });
  }

  return { pending, run };
}

function usePatch(target: TicketTarget) {
  const mutation = useTicketMutation();
  return {
    pending: mutation.pending,
    patch: (patch: TicketPatch, onError?: () => void, onSuccess?: () => void) =>
      mutation.run(
        () => updateTicket({ ...target, patch }),
        onError,
        onSuccess,
      ),
  };
}

export function TicketTitleField({
  target,
  value,
  canEdit,
}: {
  target: TicketTarget;
  value: string;
  canEdit: boolean;
}) {
  const t = useTranslations("tickets");
  const { pending, patch } = usePatch(target);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value);
  const [shown, setShown] = useState(value);

  function save() {
    const next = draft.trim();
    setEditing(false);
    if (!next || next === shown) {
      setDraft(shown);
      return;
    }
    const previous = shown;
    setShown(next);
    patch({ field: "title", value: next }, () => {
      setShown(previous);
      setDraft(previous);
    });
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === "Enter") save();
    if (event.key === "Escape") {
      setDraft(shown);
      setEditing(false);
    }
  }

  if (editing) {
    return (
      <Input
        autoFocus
        value={draft}
        maxLength={255}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={save}
        onKeyDown={onKeyDown}
        aria-label={t("fields.title")}
        className="h-auto py-1 text-2xl font-semibold md:text-2xl"
        data-testid="title-input"
      />
    );
  }

  return (
    <h1 className="group flex items-start gap-2 text-2xl font-semibold break-words">
      <span
        data-testid="ticket-title"
        className={pending ? "opacity-60" : undefined}
      >
        {shown}
      </span>
      {canEdit ? (
        <Button
          variant="ghost"
          size="icon"
          className="mt-0.5 size-7 shrink-0 opacity-60 group-hover:opacity-100"
          onClick={() => {
            setDraft(shown);
            setEditing(true);
          }}
          aria-label={t("editTitle")}
          data-testid="edit-title"
        >
          <Pencil className="size-4" />
        </Button>
      ) : null}
    </h1>
  );
}

export function TicketDescriptionField({
  target,
  value,
  canEdit,
}: {
  target: TicketTarget;
  value: string | null;
  canEdit: boolean;
}) {
  const t = useTranslations("tickets");
  const tCommon = useTranslations("common");
  const { pending, patch } = usePatch(target);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(value ?? "");

  function save() {
    patch(
      { field: "description", value: draft.trim() ? draft : null },
      undefined,
      () => setEditing(false),
    );
  }

  return (
    <section className="grid gap-2">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">{t("fields.description")}</h2>
        {canEdit && !editing ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              setDraft(value ?? "");
              setEditing(true);
            }}
            data-testid="edit-description"
          >
            <Pencil className="size-4" />
            {t("editDescription")}
          </Button>
        ) : null}
      </div>
      {editing ? (
        <div className="grid gap-2">
          <MarkdownEditor
            value={draft}
            onChange={setDraft}
            rows={10}
            autoFocus
          />
          <div className="flex gap-2">
            <Button size="sm" onClick={save} disabled={pending}>
              {pending ? tCommon("saving") : tCommon("save")}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setEditing(false)}
              disabled={pending}
            >
              {tCommon("cancel")}
            </Button>
          </div>
        </div>
      ) : value ? (
        <Markdown source={value} />
      ) : (
        <p className="text-sm text-muted-foreground">{t("noDescription")}</p>
      )}
    </section>
  );
}

function FieldRow({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-1.5">
      <label
        htmlFor={htmlFor}
        className="text-xs font-medium text-muted-foreground"
      >
        {label}
      </label>
      {children}
    </div>
  );
}

export type TicketFieldsProps = {
  target: TicketTarget;
  projectId: string;
  canEdit: boolean;
  ticketKey: string;
  type: TicketType;
  hasChildren: boolean;
  statusKey: string;
  statuses: BoardStatus[];
  priority: TicketPriority;
  assigneeId: string | null;
  parentId: string | null;
  dueDate: string | null;
  labels: string[];
  people: PersonOption[];
  parentOptions: ParentOption[];
  availableLabels: LabelOption[];
};

/** Inline-editable sidebar fields; each change is one single-field patch (§10). */
export function TicketFields(props: TicketFieldsProps) {
  const t = useTranslations("tickets");
  const { target, canEdit } = props;
  const { patch } = usePatch(target);
  const labelsMutation = useTicketMutation();
  const statusMutation = useTicketMutation();
  const tAll = useTranslations();
  const tStatus = useTranslations("tickets.status");
  const [statusKey, setStatusKey] = useState(props.statusKey);
  const [type, setType] = useState(props.type);
  const [priority, setPriority] = useState(props.priority);
  const [assigneeId, setAssigneeId] = useState(props.assigneeId);
  const [parentId, setParentId] = useState(props.parentId);
  const [dueDate, setDueDate] = useState(props.dueDate ?? "");
  const [labels, setLabels] = useState(props.labels);

  function change<V>(
    setter: (v: V) => void,
    previous: V,
    next: V,
    build: (v: V) => TicketPatch,
  ) {
    setter(next);
    patch(build(next), () => setter(previous));
  }

  function changeStatus(next: string) {
    const previous = statusKey;
    setStatusKey(next);
    statusMutation.run(
      () =>
        moveTicket({
          ...target,
          statusKey: next,
          afterId: null,
          beforeId: null,
        }),
      () => setStatusKey(previous),
      (data) => {
        // Closing a parent with open subtasks is allowed, with a warning.
        if (data.openSubtasks > 0) {
          toast.warning(
            tAll("tickets.subtasks.closeWarning", {
              key: props.ticketKey,
              count: data.openSubtasks,
            }),
          );
        }
      },
    );
  }

  return (
    <div className="grid gap-4" data-testid="ticket-fields">
      <FieldRow label={t("fields.status")} htmlFor="field-status">
        <Select
          value={statusKey}
          disabled={!canEdit || statusMutation.pending}
          onValueChange={(v) => {
            if (v !== statusKey) changeStatus(v);
          }}
        >
          <SelectTrigger
            id="field-status"
            className="w-full"
            data-testid="field-status"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {props.statuses.map((s) => (
              <SelectItem
                key={s.id}
                value={s.key}
                data-testid={`status-option-${s.key}`}
              >
                {s.name ?? (tStatus.has(s.key) ? tStatus(s.key) : s.key)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FieldRow>

      <FieldRow label={t("fields.type")} htmlFor="field-type">
        <Select
          value={type}
          disabled={!canEdit}
          onValueChange={(v) =>
            change(setType, type, v as TicketType, (value) => ({
              field: "type",
              value,
            }))
          }
        >
          <SelectTrigger
            id="field-type"
            className="w-full"
            data-testid="field-type"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {TICKET_TYPES.map((v) => (
              <SelectItem
                key={v}
                value={v}
                disabled={!typeChangeAllowed(type, v, props.hasChildren)}
              >
                <TicketTypeIcon type={v} />
                {t(`type.${v}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FieldRow>

      <FieldRow label={t("fields.priority")} htmlFor="field-priority">
        <Select
          value={priority}
          disabled={!canEdit}
          onValueChange={(v) =>
            change(setPriority, priority, v as TicketPriority, (value) => ({
              field: "priority",
              value,
            }))
          }
        >
          <SelectTrigger
            id="field-priority"
            className="w-full"
            data-testid="field-priority"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {[...TICKET_PRIORITIES].reverse().map((v) => (
              <SelectItem key={v} value={v}>
                <PriorityIcon priority={v} />
                {t(`priority.${v}`)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FieldRow>

      <FieldRow label={t("fields.assignee")} htmlFor="field-assignee">
        <AssigneePicker
          id="field-assignee"
          people={props.people}
          value={assigneeId}
          disabled={!canEdit}
          onChange={(v) =>
            change(setAssigneeId, assigneeId, v, (value) => ({
              field: "assignee_id",
              value,
            }))
          }
        />
      </FieldRow>

      {type === "epic" ? null : (
        <FieldRow
          label={
            type === "subtask" ? t("subtasks.parentField") : t("fields.parent")
          }
          htmlFor="field-parent"
        >
          <ParentPicker
            id="field-parent"
            mode={type === "subtask" ? "subtask" : "epic"}
            options={parentOptionsFor(type, props.parentOptions)}
            value={parentId}
            disabled={!canEdit}
            search={{
              orgId: target.orgId,
              projectId: props.projectId,
              exceptId: target.ticketId,
            }}
            onChange={(v) =>
              change(setParentId, parentId, v, (value) => ({
                field: "parent_id",
                value,
              }))
            }
          />
        </FieldRow>
      )}

      <FieldRow label={t("fields.dueDate")} htmlFor="field-due">
        <Input
          id="field-due"
          type="date"
          value={dueDate}
          disabled={!canEdit}
          onChange={(e) => {
            const next = e.target.value;
            change(setDueDate, dueDate, next, (value) => ({
              field: "due_date",
              value: value || null,
            }));
          }}
          data-testid="field-due"
        />
      </FieldRow>

      <FieldRow label={t("fields.labels")}>
        {canEdit ? (
          <LabelPicker
            available={props.availableLabels}
            value={labels}
            onChange={(next) => {
              const previous = labels;
              setLabels(next);
              labelsMutation.run(
                () => setTicketLabels({ ...target, labels: next }),
                () => setLabels(previous),
              );
            }}
          />
        ) : labels.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {labels.map((name) => (
              <LabelChip
                key={name}
                name={name}
                color={
                  props.availableLabels.find((l) => l.name === name)?.color
                }
              />
            ))}
          </div>
        ) : (
          <span className="text-sm text-muted-foreground">{t("noLabels")}</span>
        )}
      </FieldRow>
    </div>
  );
}

export function DeleteTicketButton({
  target,
  ticketKey,
  type,
  redirectTo,
}: {
  target: TicketTarget;
  ticketKey: string;
  type: TicketType;
  redirectTo: string;
}) {
  const t = useTranslations("tickets.delete");
  const tCommon = useTranslations("common");
  const router = useRouter();
  const mutation = useTicketMutation();

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="text-destructive"
          data-testid="delete-ticket"
        >
          <Trash2 className="size-4" />
          {t("action")}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("title", { key: ticketKey })}</AlertDialogTitle>
          <AlertDialogDescription>
            {/* Only bug/task/story take subtasks with them (delete_subtasks). */}
            {canHaveSubtasks(type)
              ? t("descriptionWithSubtasks")
              : t("description")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-white hover:bg-destructive/90"
            disabled={mutation.pending}
            onClick={() =>
              mutation.run(
                () => deleteTicket(target),
                undefined,
                () => {
                  toast.success(t("deleted", { key: ticketKey }));
                  router.push(redirectTo);
                },
              )
            }
          >
            {t("confirm")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
