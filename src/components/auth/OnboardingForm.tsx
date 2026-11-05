"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { applyFieldErrors, TextField } from "@/components/forms/fields";
import { FormAlert } from "@/components/forms/FormAlert";
import { i18nZodResolver } from "@/components/forms/resolver";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { useRouter } from "@/i18n/navigation";
import { publicEnv } from "@/lib/env-public";
import { createOrgSchema } from "@/lib/domain/schemas";
import { slugify } from "@/lib/domain/slug";
import { createOrganization } from "@/server/actions/orgs";

export function OnboardingForm() {
  const t = useTranslations("org.onboarding");
  const tCommon = useTranslations("common");
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [slugTouched, setSlugTouched] = useState(false);
  const form = useForm({
    resolver: i18nZodResolver(createOrgSchema),
    defaultValues: { name: "", slug: "" },
  });
  const slug = useWatch({ control: form.control, name: "slug" });

  const onSubmit = form.handleSubmit((values) => {
    setErrorKey(null);
    startTransition(async () => {
      const result = await createOrganization(values);
      if (result.ok) {
        router.push(`/${result.data.slug}/projects`);
        router.refresh();
        return;
      }
      if (
        result.error.code === "slug_taken" ||
        result.error.code === "slug_reserved"
      ) {
        applyFieldErrors(form, { slug: [{ key: result.error.messageKey }] });
        return;
      }
      if (!applyFieldErrors(form, result.error.fieldErrors)) {
        setErrorKey(result.error.messageKey);
      }
    });
  });

  const host = publicEnv.appUrl.replace(/^https?:\/\//, "");

  return (
    <Form {...form}>
      <form onSubmit={onSubmit} className="grid gap-4" noValidate>
        <FormAlert messageKey={errorKey} />
        <TextField
          control={form.control}
          name="name"
          label={t("name")}
          autoFocus
          onChange={(e) => {
            form.setValue("name", e.target.value);
            if (!slugTouched) form.setValue("slug", slugify(e.target.value));
          }}
        />
        <TextField
          control={form.control}
          name="slug"
          label={t("slug")}
          description={t("slugHint", {
            url: `${host}/…/${slug || "mi-empresa"}`,
          })}
          onChange={(e) => {
            setSlugTouched(true);
            form.setValue("slug", e.target.value.toLowerCase());
          }}
        />
        <Button
          type="submit"
          disabled={pending}
          data-testid="create-org-submit"
        >
          {pending ? tCommon("creating") : t("submit")}
        </Button>
      </form>
    </Form>
  );
}
