"use client";

import {
  ArrowDown,
  ArrowUp,
  Flag,
  MoreHorizontal,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { statusLabel } from "@/components/board/SortableCard";
import { useActionRunner } from "@/components/forms/use-action-runner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { STATUS_CATEGORIES, type StatusCategory } from "@/lib/domain/enums";
import {
  createStatus,
  deleteStatus,
  reorderStatuses,
  setInitialStatus,
  updateStatus,
} from "@/server/actions/statuses";

export type StatusItem = {
  id: string;
  key: string;
  name: string | null;
  category: StatusCategory;
  isInitial: boolean;
  ticketCount: number;
};

const MAX_STATUSES = 20;
const MAX_NAME = 40;

function CategorySelect({
  id,
  value,
  onChange,
}: {
  id: string;
  value: StatusCategory;
  onChange: (value: StatusCategory) => void;
}) {
  const t = useTranslations("projects.statuses");
  return (
    <Select value={value} onValueChange={(v) => onChange(v as StatusCategory)}>
      <SelectTrigger id={id} className="w-full sm:w-44">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {STATUS_CATEGORIES.map((c) => (
          <SelectItem key={c} value={c}>
            {t(`category.${c}`)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Project settings: the project's statuses (board columns). Admins add,
 * rename, recategorize, reorder, choose the initial status and delete them.
 */
export function ProjectStatusesCard({
  orgId,
  projectId,
  statuses,
  canEdit,
}: {
  orgId: string;
  projectId: string;
  statuses: StatusItem[];
  canEdit: boolean;
}) {
  const t = useTranslations("projects.statuses");
  const tStatus = useTranslations("tickets.status");
  const { pending, run } = useActionRunner();

  const [newName, setNewName] = useState("");
  const [newCategory, setNewCategory] = useState<StatusCategory>("todo");
  const [editing, setEditing] = useState<StatusItem | null>(null);
  const [editName, setEditName] = useState("");
  const [editCategory, setEditCategory] = useState<StatusCategory>("todo");
  const [deleting, setDeleting] = useState<StatusItem | null>(null);
  const [target, setTarget] = useState<string>("");

  const label = (s: Pick<StatusItem, "key" | "name">) =>
    statusLabel(s, tStatus);
  const full = statuses.length >= MAX_STATUSES;

  function add(event: React.FormEvent) {
    event.preventDefault();
    const name = newName.trim();
    if (!name) return;
    run(() => createStatus({ orgId, projectId, name, category: newCategory }), {
      onSuccess: () => {
        toast.success(t("created", { name }));
        setNewName("");
      },
    });
  }

  function move(index: number, delta: -1 | 1) {
    const ids = statuses.map((s) => s.id);
    const other = index + delta;
    if (other < 0 || other >= ids.length) return;
    [ids[index], ids[other]] = [ids[other]!, ids[index]!];
    run(() => reorderStatuses({ orgId, projectId, statusIds: ids }));
  }

  function openEdit(status: StatusItem) {
    setEditing(status);
    setEditName(label(status));
    setEditCategory(status.category);
  }

  function saveEdit(event: React.FormEvent) {
    event.preventDefault();
    if (!editing) return;
    const name = editName.trim();
    // A default status keeps its translated label unless it was renamed.
    const keepName = editing.name === null && name === label(editing);
    run(
      () =>
        updateStatus({
          orgId,
          statusId: editing.id,
          name: keepName ? null : name,
          category: editCategory,
        }),
      {
        onSuccess: () => {
          toast.success(t("updated", { name }));
          setEditing(null);
        },
      },
    );
  }

  function makeInitial(status: StatusItem) {
    run(() => setInitialStatus({ orgId, statusId: status.id }), {
      onSuccess: () => toast.success(t("initialSet", { name: label(status) })),
    });
  }

  function openDelete(status: StatusItem) {
    setDeleting(status);
    setTarget(statuses.find((s) => s.id !== status.id)?.id ?? "");
  }

  function confirmDelete() {
    if (!deleting) return;
    const status = deleting;
    run(
      () =>
        deleteStatus({
          orgId,
          statusId: status.id,
          targetStatusId: status.ticketCount > 0 ? target || null : null,
        }),
      {
        onSuccess: (data) => {
          toast.success(
            t("deleted", { name: label(status), count: data.moved }),
          );
          setDeleting(null);
        },
      },
    );
  }

  return (
    <div className="grid gap-4" data-testid="project-statuses">
      <ol className="divide-y rounded-md border">
        {statuses.map((status, index) => (
          <li
            key={status.id}
            className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2"
            data-testid="status-row"
            data-status-key={status.key}
          >
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <span className="truncate font-medium">{label(status)}</span>
              <Badge variant="secondary">
                {t(`category.${status.category}`)}
              </Badge>
              {status.isInitial ? (
                <Badge variant="outline">{t("initial")}</Badge>
              ) : null}
              <span className="text-xs text-muted-foreground">
                {t("tickets", { count: status.ticketCount })}
              </span>
            </div>
            {canEdit ? (
              <div className="flex items-center gap-1">
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={pending || index === 0}
                  onClick={() => move(index, -1)}
                  aria-label={t("moveUp", { name: label(status) })}
                >
                  <ArrowUp className="size-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={pending || index === statuses.length - 1}
                  onClick={() => move(index, 1)}
                  aria-label={t("moveDown", { name: label(status) })}
                >
                  <ArrowDown className="size-4" />
                </Button>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      disabled={pending}
                      aria-label={t("actions", { name: label(status) })}
                      data-testid="status-actions"
                    >
                      <MoreHorizontal className="size-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => openEdit(status)}>
                      <Pencil className="size-4" />
                      {t("edit")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={status.isInitial}
                      onSelect={() => makeInitial(status)}
                    >
                      <Flag className="size-4" />
                      {t("makeInitial")}
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      variant="destructive"
                      disabled={status.isInitial}
                      onSelect={() => openDelete(status)}
                    >
                      <Trash2 className="size-4" />
                      {t("delete")}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ) : null}
          </li>
        ))}
      </ol>

      {canEdit ? (
        <form
          onSubmit={add}
          className="grid gap-2 sm:flex sm:items-end"
          data-testid="add-status"
        >
          <div className="grid flex-1 gap-1.5">
            <Label htmlFor="new-status-name">{t("name")}</Label>
            <Input
              id="new-status-name"
              value={newName}
              maxLength={MAX_NAME}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={t("namePlaceholder")}
              disabled={full}
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="new-status-category">{t("categoryLabel")}</Label>
            <CategorySelect
              id="new-status-category"
              value={newCategory}
              onChange={setNewCategory}
            />
          </div>
          <Button type="submit" disabled={pending || full || !newName.trim()}>
            <Plus className="size-4" />
            {t("add")}
          </Button>
        </form>
      ) : null}
      {canEdit ? (
        <p className="text-xs text-muted-foreground">
          {full ? t("limitReached", { max: MAX_STATUSES }) : t("categoryHint")}
        </p>
      ) : null}

      <Dialog
        open={editing !== null}
        onOpenChange={(open) => (open ? null : setEditing(null))}
      >
        <DialogContent>
          <form onSubmit={saveEdit} className="grid gap-4">
            <DialogHeader>
              <DialogTitle>{t("editTitle")}</DialogTitle>
              <DialogDescription>{t("editDescription")}</DialogDescription>
            </DialogHeader>
            <div className="grid gap-1.5">
              <Label htmlFor="edit-status-name">{t("name")}</Label>
              <Input
                id="edit-status-name"
                value={editName}
                maxLength={MAX_NAME}
                onChange={(e) => setEditName(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="edit-status-category">{t("categoryLabel")}</Label>
              <CategorySelect
                id="edit-status-category"
                value={editCategory}
                onChange={setEditCategory}
              />
              {editing && editCategory !== editing.category ? (
                <p className="text-xs text-muted-foreground">
                  {t("categoryChangeHint", { count: editing.ticketCount })}
                </p>
              ) : null}
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setEditing(null)}
              >
                {t("cancel")}
              </Button>
              <Button type="submit" disabled={pending || !editName.trim()}>
                {t("save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleting !== null}
        onOpenChange={(open) => (open ? null : setDeleting(null))}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {t("deleteTitle", { name: deleting ? label(deleting) : "" })}
            </DialogTitle>
            <DialogDescription>
              {deleting && deleting.ticketCount > 0
                ? t("deleteWithTickets", { count: deleting.ticketCount })
                : t("deleteEmpty")}
            </DialogDescription>
          </DialogHeader>
          {deleting && deleting.ticketCount > 0 ? (
            <div className="grid gap-1.5">
              <Label htmlFor="delete-status-target">{t("moveTo")}</Label>
              <Select value={target} onValueChange={setTarget}>
                <SelectTrigger id="delete-status-target" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {statuses
                    .filter((s) => s.id !== deleting.id)
                    .map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {label(s)}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              {t("cancel")}
            </Button>
            <Button
              variant="destructive"
              disabled={
                pending ||
                (deleting !== null && deleting.ticketCount > 0 && !target)
              }
              onClick={confirmDelete}
              data-testid="confirm-delete-status"
            >
              {t("delete")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
