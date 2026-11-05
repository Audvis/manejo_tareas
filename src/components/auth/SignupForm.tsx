"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { applyFieldErrors, TextField } from "@/components/forms/fields";
import { FormAlert } from "@/components/forms/FormAlert";
import { i18nZodResolver } from "@/components/forms/resolver";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { signUpSchema } from "@/lib/domain/schemas";
import { signUp } from "@/server/actions/auth";

export function SignupForm({ next }: { next?: string }) {
  const t = useTranslations("auth");
  const [pending, startTransition] = useTransition();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [confirm, setConfirm] = useState(false);
  const form = useForm({
    resolver: i18nZodResolver(signUpSchema),
    defaultValues: { displayName: "", email: "", password: "", next },
  });

  const onSubmit = form.handleSubmit((values) => {
    setErrorKey(null);
    startTransition(async () => {
      const result = await signUp(values);
      if (result.ok) {
        if (result.data.redirectTo)
          window.location.assign(result.data.redirectTo);
        else setConfirm(true);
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
        {confirm ? (
          <FormAlert messageKey="auth.signup.confirmEmail" variant="success" />
        ) : null}
        <TextField
          control={form.control}
          name="displayName"
          label={t("signup.displayName")}
          autoComplete="name"
          autoFocus
        />
        <TextField
          control={form.control}
          name="email"
          label={t("signup.email")}
          type="email"
          autoComplete="email"
        />
        <TextField
          control={form.control}
          name="password"
          label={t("signup.password")}
          description={t("signup.passwordHint")}
          type="password"
          autoComplete="new-password"
        />
        <Button type="submit" disabled={pending} data-testid="signup-submit">
          {pending ? t("submitting") : t("signup.submit")}
        </Button>
      </form>
    </Form>
  );
}
