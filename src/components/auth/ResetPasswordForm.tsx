"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { applyFieldErrors, TextField } from "@/components/forms/fields";
import { FormAlert } from "@/components/forms/FormAlert";
import { i18nZodResolver } from "@/components/forms/resolver";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { updatePasswordSchema } from "@/lib/domain/schemas";
import { updatePassword } from "@/server/actions/auth";

export function ResetPasswordForm() {
  const t = useTranslations("auth");
  const [pending, startTransition] = useTransition();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const form = useForm({
    resolver: i18nZodResolver(updatePasswordSchema),
    defaultValues: { password: "", confirm: "" },
  });

  const onSubmit = form.handleSubmit((values) => {
    setErrorKey(null);
    startTransition(async () => {
      const result = await updatePassword(values);
      if (result.ok) {
        toast.success(t("reset.success"));
        window.location.assign(result.data.redirectTo);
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
          name="password"
          label={t("reset.password")}
          type="password"
          autoComplete="new-password"
          autoFocus
        />
        <TextField
          control={form.control}
          name="confirm"
          label={t("reset.confirm")}
          type="password"
          autoComplete="new-password"
        />
        <Button type="submit" disabled={pending}>
          {pending ? t("submitting") : t("reset.submit")}
        </Button>
      </form>
    </Form>
  );
}
