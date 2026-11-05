"use client";

import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { applyFieldErrors, TextField } from "@/components/forms/fields";
import { FormAlert } from "@/components/forms/FormAlert";
import { i18nZodResolver } from "@/components/forms/resolver";
import { Button } from "@/components/ui/button";
import { Form } from "@/components/ui/form";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Link } from "@/i18n/navigation";
import { magicLinkSchema, signInSchema } from "@/lib/domain/schemas";
import { sendMagicLink, signIn } from "@/server/actions/auth";

function PasswordForm({ next }: { next?: string }) {
  const t = useTranslations("auth");
  const [pending, startTransition] = useTransition();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const form = useForm({
    resolver: i18nZodResolver(signInSchema),
    defaultValues: { email: "", password: "", next },
  });

  const onSubmit = form.handleSubmit((values) => {
    setErrorKey(null);
    startTransition(async () => {
      const result = await signIn(values);
      if (result.ok) {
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
          name="email"
          label={t("login.email")}
          type="email"
          autoComplete="email"
          autoFocus
        />
        <TextField
          control={form.control}
          name="password"
          label={t("login.password")}
          type="password"
          autoComplete="current-password"
        />
        <div className="-mt-2 text-right text-sm">
          <Link
            href="/forgot-password"
            className="text-muted-foreground underline-offset-4 hover:underline"
          >
            {t("login.forgot")}
          </Link>
        </div>
        <Button type="submit" disabled={pending} data-testid="login-submit">
          {pending ? t("submitting") : t("login.submit")}
        </Button>
      </form>
    </Form>
  );
}

function MagicLinkForm({ next }: { next?: string }) {
  const t = useTranslations("auth");
  const [pending, startTransition] = useTransition();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const form = useForm({
    resolver: i18nZodResolver(magicLinkSchema),
    defaultValues: { email: "", next },
  });

  const onSubmit = form.handleSubmit((values) => {
    setErrorKey(null);
    startTransition(async () => {
      const result = await sendMagicLink(values);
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
        <p className="text-sm text-muted-foreground">{t("login.magicHint")}</p>
        <FormAlert messageKey={errorKey} />
        {sent ? (
          <FormAlert messageKey="auth.login.magicSent" variant="success" />
        ) : null}
        <TextField
          control={form.control}
          name="email"
          label={t("login.email")}
          type="email"
          autoComplete="email"
        />
        <Button type="submit" disabled={pending} data-testid="magic-submit">
          {pending ? t("submitting") : t("login.magicSubmit")}
        </Button>
      </form>
    </Form>
  );
}

export function LoginForm({
  next,
  linkInvalid,
}: {
  next?: string;
  linkInvalid?: boolean;
}) {
  const t = useTranslations("auth.login");
  return (
    <div className="grid gap-4">
      {linkInvalid ? <FormAlert messageKey="auth.login.linkInvalid" /> : null}
      <Tabs defaultValue="password">
        <TabsList className="grid w-full grid-cols-2">
          <TabsTrigger value="password">{t("passwordTab")}</TabsTrigger>
          <TabsTrigger value="magic" data-testid="magic-tab">
            {t("magicTab")}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="password" className="pt-2">
          <PasswordForm next={next} />
        </TabsContent>
        <TabsContent value="magic" className="pt-2">
          <MagicLinkForm next={next} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
