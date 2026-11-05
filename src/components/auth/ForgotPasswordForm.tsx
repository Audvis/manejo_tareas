"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { applyFieldErrors, TextField } from "@/components/forms/fields";
import { FormAlert } from "@/components/forms/FormAlert";
import { i18nZodResolver } from "@/components/forms/resolver";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { forgotPasswordSchema } from "@/lib/domain/schemas";
import { requestPasswordReset } from "@/server/actions/auth";

export function ForgotPasswordForm() {
  const t = useTranslations("auth");
  const [pending, startTransition] = useTransition();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const form = useForm({
    resolver: i18nZodResolver(forgotPasswordSchema),
    defaultValues: { email: "" },
  });

  const onSubmit = form.handleSubmit((values) => {
    setErrorKey(null);
    startTransition(async () => {
      const result = await requestPasswordReset(values);
      if (result.ok) {
        setSent(true);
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
        {sent ? (
          <FormAlert messageKey="auth.forgot.sent" variant="success" />
        ) : null}
        <TextField
          control={form.control}
          name="email"
          label={t("forgot.email")}
          type="email"
          autoComplete="email"
          autoFocus
        />
        <Button type="submit" disabled={pending}>
          {pending ? t("submitting") : t("forgot.submit")}
        </Button>
      </form>
    </Form>
  );
}
