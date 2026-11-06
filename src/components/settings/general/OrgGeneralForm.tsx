"use client";

import { TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { toast } from "sonner";
import { applyFieldErrors, TextField } from "@/components/forms/fields";
import { FormAlert } from "@/components/forms/FormAlert";
import { i18nZodResolver } from "@/components/forms/resolver";
import { TranslatedFormMessage } from "@/components/forms/TranslatedFormMessage";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
} from "@/components/ui/form";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useRouter } from "@/i18n/navigation";
import { LOCALES, updateOrgSchema } from "@/lib/domain/schemas";
import { updateOrganization } from "@/server/actions/orgs";

/** Settings → General (ORG-3): name, slug (with warning), default_locale. */
export function OrgGeneralForm({
  org,
  canEdit,
}: {
  org: { id: string; name: string; slug: string; defaultLocale: string };
  canEdit: boolean;
}) {
  const t = useTranslations("settings.general");
  const tCommon = useTranslations("common");
  const tLanguage = useTranslations("common.language");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const form = useForm({
    resolver: i18nZodResolver(updateOrgSchema),
    defaultValues: {
      orgId: org.id,
      name: org.name,
      slug: org.slug,
      defaultLocale: (org.defaultLocale === "en" ? "en" : "es") as "es" | "en",
    },
  });
  const slug = useWatch({ control: form.control, name: "slug" });

  const onSubmit = form.handleSubmit((values) => {
    setErrorKey(null);
    startTransition(async () => {
      const result = await updateOrganization(values);
      if (result.ok) {
        toast.success(t("saved"));
        if (result.data.slug !== org.slug) {
          router.replace(`/${result.data.slug}/settings/general`);
        }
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
        <TextField
          control={form.control}
          name="name"
          label={t("name")}
          disabled={!canEdit}
          maxLength={80}
          data-testid="org-name"
        />
        <TextField
          control={form.control}
          name="slug"
          label={t("slug")}
          description={t("slugHint")}
          disabled={!canEdit}
          maxLength={40}
          data-testid="org-slug"
        />
        {slug !== org.slug ? (
          <Alert data-testid="slug-warning">
            <TriangleAlert className="size-4" />
            <AlertDescription>{t("slugWarning")}</AlertDescription>
          </Alert>
        ) : null}
        <FormField
          control={form.control}
          name="defaultLocale"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("defaultLocale")}</FormLabel>
              <Select
                value={field.value}
                onValueChange={field.onChange}
                disabled={!canEdit}
              >
                <FormControl>
                  <SelectTrigger className="w-56" data-testid="org-locale">
                    <SelectValue />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {LOCALES.map((l) => (
                    <SelectItem key={l} value={l}>
                      {tLanguage(l)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FormDescription>{t("defaultLocaleHint")}</FormDescription>
              <TranslatedFormMessage />
            </FormItem>
          )}
        />
        {canEdit ? (
          <div>
            <Button type="submit" disabled={pending} data-testid="save-org">
              {pending ? tCommon("saving") : tCommon("save")}
            </Button>
          </div>
        ) : null}
      </form>
    </Form>
  );
}
