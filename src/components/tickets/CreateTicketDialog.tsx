"use client";

import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { applyFieldErrors, TextField } from "@/components/forms/fields";
import { FormAlert } from "@/components/forms/FormAlert";
import { i18nZodResolver } from "@/components/forms/resolver";
import { TranslatedFormMessage } from "@/components/forms/TranslatedFormMessage";
import { MarkdownEditor } from "@/components/markdown/MarkdownEditor";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useRouter } from "@/i18n/navigation";
import { TICKET_PRIORITIES, TICKET_TYPES } from "@/lib/domain/enums";
import { createTicketSchema } from "@/lib/domain/schemas";
import { createTicket } from "@/server/actions/tickets";
import { AssigneePicker, type PersonOption } from "./AssigneePicker";
import {
  ParentPicker,
  parentOptionsFor,
  type ParentOption,
} from "./ParentPicker";
import { LabelPicker, type LabelOption } from "./LabelPicker";
import { PriorityIcon } from "./PriorityIcon";
import { TicketTypeIcon } from "./TicketTypeIcon";

export type ProjectOption = { id: string; key: string; name: string };

export function CreateTicketDialog({
  orgId,
  orgSlug,
  projects,
  defaultProjectId,
  people,
  labels,
  parentsByProject,
  triggerLabel,
  triggerVariant = "default",
  openCreated = true,
}: {
  orgId: string;
  orgSlug: string;
  projects: ProjectOption[];
  defaultProjectId?: string;
  people: PersonOption[];
  labels: LabelOption[];
  /** Epics and subtask parents of each project. */
  parentsByProject: Record<string, ParentOption[]>;
  triggerLabel?: string;
  triggerVariant?: "default" | "outline" | "secondary";
  /** Navigate to the new ticket (default) or stay and refresh (board). */
  openCreated?: boolean;
}) {
  const t = useTranslations("tickets");
  const tCommon = useTranslations("common");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const initialProject = defaultProjectId ?? projects[0]?.id ?? "";

  const form = useForm({
    resolver: i18nZodResolver(createTicketSchema),
    defaultValues: {
      orgId,
      projectId: initialProject,
      type: "task" as const,
      title: "",
      description: "",
      priority: "medium" as const,
      assigneeId: null,
      parentId: null,
      dueDate: null,
      labels: [] as string[],
    },
  });
  const projectId = useWatch({ control: form.control, name: "projectId" });
  const type = useWatch({ control: form.control, name: "type" });
  const parentOptions = parentOptionsFor(
    type,
    parentsByProject[projectId] ?? [],
  );

  const onSubmit = form.handleSubmit((values) => {
    setErrorKey(null);
    startTransition(async () => {
      const result = await createTicket({
        ...values,
        parentId: values.type === "epic" ? null : values.parentId,
      });
      if (result.ok) {
        toast.success(t("create.created", { key: result.data.key }));
        setOpen(false);
        form.reset();
        if (openCreated) router.push(`/${orgSlug}/browse/${result.data.key}`);
        router.refresh();
        return;
      }
      if (!applyFieldErrors(form, result.error.fieldErrors)) {
        setErrorKey(result.error.messageKey);
      }
    });
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setErrorKey(null);
      }}
    >
      <DialogTrigger asChild>
        <Button
          variant={triggerVariant}
          size="sm"
          disabled={projects.length === 0}
          data-testid="create-ticket"
        >
          <Plus className="size-4" />
          {triggerLabel ?? t("create.title")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{t("create.title")}</DialogTitle>
          <DialogDescription className="sr-only">
            {t("create.title")}
          </DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={onSubmit} className="grid gap-4" noValidate>
            <FormAlert messageKey={errorKey} />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="projectId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("fields.project")}</FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={(v) => {
                        field.onChange(v);
                        form.setValue("parentId", null);
                      }}
                    >
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {projects.map((p) => (
                          <SelectItem key={p.id} value={p.id}>
                            <span className="font-mono text-xs text-muted-foreground">
                              {p.key}
                            </span>
                            {p.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <TranslatedFormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="type"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("fields.type")}</FormLabel>
                    <Select
                      value={field.value}
                      onValueChange={(v) => {
                        // Epics and subtasks pick from different parents.
                        if ((v === "subtask") !== (field.value === "subtask")) {
                          form.setValue("parentId", null);
                        }
                        field.onChange(v);
                      }}
                    >
                      <FormControl>
                        <SelectTrigger
                          className="w-full"
                          data-testid="create-type"
                        >
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {TICKET_TYPES.map((v) => (
                          <SelectItem key={v} value={v}>
                            <TicketTypeIcon type={v} />
                            {t(`type.${v}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <TranslatedFormMessage />
                  </FormItem>
                )}
              />
            </div>
            <TextField
              control={form.control}
              name="title"
              label={t("fields.title")}
              autoFocus
              maxLength={255}
              data-testid="create-title"
            />
            <FormField
              control={form.control}
              name="description"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("fields.description")}</FormLabel>
                  <MarkdownEditor
                    value={field.value ?? ""}
                    onChange={field.onChange}
                    rows={6}
                  />
                  <TranslatedFormMessage />
                </FormItem>
              )}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                control={form.control}
                name="priority"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("fields.priority")}</FormLabel>
                    <Select value={field.value} onValueChange={field.onChange}>
                      <FormControl>
                        <SelectTrigger className="w-full">
                          <SelectValue />
                        </SelectTrigger>
                      </FormControl>
                      <SelectContent>
                        {[...TICKET_PRIORITIES].reverse().map((v) => (
                          <SelectItem key={v} value={v}>
                            <PriorityIcon priority={v} />
                            {t(`priority.${v}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <TranslatedFormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="assigneeId"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("fields.assignee")}</FormLabel>
                    <AssigneePicker
                      people={people}
                      value={field.value ?? null}
                      onChange={field.onChange}
                    />
                    <TranslatedFormMessage />
                  </FormItem>
                )}
              />
              <FormField
                control={form.control}
                name="dueDate"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>{t("fields.dueDate")}</FormLabel>
                    <FormControl>
                      <Input
                        type="date"
                        value={field.value ?? ""}
                        onChange={(e) => field.onChange(e.target.value || null)}
                      />
                    </FormControl>
                    <TranslatedFormMessage />
                  </FormItem>
                )}
              />
              {type === "epic" ? null : (
                <FormField
                  control={form.control}
                  name="parentId"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>
                        {type === "subtask"
                          ? t("subtasks.parentField")
                          : t("fields.parent")}
                      </FormLabel>
                      <ParentPicker
                        mode={type === "subtask" ? "subtask" : "epic"}
                        options={parentOptions}
                        value={field.value ?? null}
                        onChange={field.onChange}
                        search={projectId ? { orgId, projectId } : undefined}
                      />
                      <TranslatedFormMessage />
                    </FormItem>
                  )}
                />
              )}
            </div>
            <FormField
              control={form.control}
              name="labels"
              render={({ field }) => (
                <FormItem>
                  <FormLabel>{t("fields.labels")}</FormLabel>
                  <LabelPicker
                    available={labels}
                    value={field.value}
                    onChange={field.onChange}
                  />
                  <TranslatedFormMessage />
                </FormItem>
              )}
            />
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setOpen(false)}
              >
                {tCommon("cancel")}
              </Button>
              <Button
                type="submit"
                disabled={pending}
                data-testid="create-ticket-submit"
              >
                {pending ? tCommon("creating") : t("create.submit")}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
