"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import {
  applyFieldErrors,
  TextareaField,
  TextField,
} from "@/components/forms/fields";
import { FormAlert } from "@/components/forms/FormAlert";
import { i18nZodResolver } from "@/components/forms/resolver";
import { TranslatedFormMessage } from "@/components/forms/TranslatedFormMessage";
import {
  AssigneePicker,
  type PersonOption,
} from "@/components/tickets/AssigneePicker";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
} from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRouter } from "@/i18n/navigation";
import { updateProjectSchema } from "@/lib/domain/schemas";
import { updateProject } from "@/server/actions/projects";

export function ProjectSettingsForm({
  orgId,
  project,
  people,
  canEdit,
}: {
  orgId: string;
  project: {
    id: string;
    key: string;
    name: string;
    description: string | null;
    defaultAssigneeId: string | null;
  };
  people: PersonOption[];
  canEdit: boolean;
}) {
  const t = useTranslations("projects.settings");
  const tCommon = useTranslations("common");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const form = useForm({
    resolver: i18nZodResolver(updateProjectSchema),
    defaultValues: {
      orgId,
      projectId: project.id,
      name: project.name,
      description: project.description ?? "",
      defaultAssigneeId: project.defaultAssigneeId,
    },
  });

  const onSubmit = form.handleSubmit((values) => {
    setErrorKey(null);
    startTransition(async () => {
      const result = await updateProject(values);
      if (result.ok) {
        toast.success(t("saved"));
        router.refresh();
        return;
      }
      if (!applyFieldErrors(form, result.error.fieldErrors)) {
        setErrorKey(result.error.messageKey);
      }
    });
  });

  return (
    <Form {...form}>
      <form onSubmit={onSubmit} className="grid gap-4" noValidate>
        <FormAlert messageKey={errorKey} />
        <div className="grid gap-2">
          <Label htmlFor="project-key-readonly">{t("key")}</Label>
          <Input
            id="project-key-readonly"
            value={project.key}
            disabled
            className="w-32 font-mono"
          />
          <p className="text-sm text-muted-foreground">{t("keyImmutable")}</p>
        </div>
        <TextField
          control={form.control}
          name="name"
          label={t("name")}
          disabled={!canEdit}
        />
        <TextareaField
          control={form.control}
          name="description"
          label={t("description")}
          rows={4}
          maxLength={5000}
          disabled={!canEdit}
        />
        <FormField
          control={form.control}
          name="defaultAssigneeId"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("defaultAssignee")}</FormLabel>
              <div className="sm:w-80">
                <AssigneePicker
                  people={people}
                  value={field.value ?? null}
                  onChange={field.onChange}
                  disabled={!canEdit}
                  emptyLabel={t("noDefaultAssignee")}
                />
              </div>
              <FormDescription>{t("defaultAssigneeHint")}</FormDescription>
              <TranslatedFormMessage />
            </FormItem>
          )}
        />
        {canEdit ? (
          <div>
            <Button type="submit" disabled={pending} data-testid="save-project">
              {pending ? tCommon("saving") : tCommon("save")}
            </Button>
          </div>
        ) : null}
      </form>
    </Form>
  );
}
