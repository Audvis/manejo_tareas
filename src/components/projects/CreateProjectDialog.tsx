"use client";

import { Plus } from "lucide-react";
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
import { Form } from "@/components/ui/form";
import { useRouter } from "@/i18n/navigation";
import { suggestProjectKey } from "@/lib/domain/project-key";
import { createProjectSchema } from "@/lib/domain/schemas";
import { createProject } from "@/server/actions/projects";

export function CreateProjectDialog({ orgId }: { orgId: string }) {
  const t = useTranslations("projects.create");
  const tProjects = useTranslations("projects");
  const tCommon = useTranslations("common");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [keyTouched, setKeyTouched] = useState(false);
  const form = useForm({
    resolver: i18nZodResolver(createProjectSchema),
    defaultValues: { orgId, key: "", name: "", description: "" },
  });

  const onSubmit = form.handleSubmit((values) => {
    setErrorKey(null);
    startTransition(async () => {
      const result = await createProject(values);
      if (result.ok) {
        toast.success(t("created", { key: result.data.key }));
        setOpen(false);
        form.reset();
        setKeyTouched(false);
        router.refresh();
        return;
      }
      if (result.error.code === "project_key_taken") {
        applyFieldErrors(form, { key: [{ key: result.error.messageKey }] });
        return;
      }
      if (!applyFieldErrors(form, result.error.fieldErrors)) {
        setErrorKey(result.error.messageKey);
      }
    });
  });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" data-testid="new-project">
          <Plus className="size-4" />
          {tProjects("new")}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <Form {...form}>
          <form onSubmit={onSubmit} className="grid gap-4" noValidate>
            <FormAlert messageKey={errorKey} />
            <TextField
              control={form.control}
              name="name"
              label={t("name")}
              autoFocus
              data-testid="project-name"
              onChange={(e) => {
                form.setValue("name", e.target.value);
                if (!keyTouched)
                  form.setValue("key", suggestProjectKey(e.target.value));
              }}
            />
            <TextField
              control={form.control}
              name="key"
              label={t("key")}
              description={t("keyHint")}
              className="font-mono uppercase"
              maxLength={10}
              data-testid="project-key"
              onChange={(e) => {
                setKeyTouched(true);
                form.setValue("key", e.target.value);
              }}
            />
            <TextareaField
              control={form.control}
              name="description"
              label={t("descriptionLabel")}
              rows={3}
              maxLength={5000}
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
                data-testid="create-project-submit"
              >
                {pending ? tCommon("creating") : t("submit")}
              </Button>
            </DialogFooter>
          </form>
        </Form>
      </DialogContent>
    </Dialog>
  );
}
