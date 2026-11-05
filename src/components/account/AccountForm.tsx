"use client";

import { useLocale, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { applyFieldErrors, TextField } from "@/components/forms/fields";
import { FormAlert } from "@/components/forms/FormAlert";
import { i18nZodResolver } from "@/components/forms/resolver";
import { TranslatedFormMessage } from "@/components/forms/TranslatedFormMessage";
import { Button } from "@/components/ui/button";
import {
  Form,
  FormControl,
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
import { usePathname, useRouter } from "@/i18n/navigation";
import { accountSchema, LOCALES } from "@/lib/domain/schemas";
import { updateAccount } from "@/server/actions/account";

export function AccountForm({
  defaults,
}: {
  defaults: {
    displayName: string;
    avatarUrl: string;
    locale: (typeof LOCALES)[number];
  };
}) {
  const t = useTranslations("account");
  const tCommon = useTranslations("common");
  const tLang = useTranslations("common.language");
  const currentLocale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const form = useForm({
    resolver: i18nZodResolver(accountSchema),
    defaultValues: defaults,
  });

  const onSubmit = form.handleSubmit((values) => {
    setErrorKey(null);
    startTransition(async () => {
      const result = await updateAccount(values);
      if (result.ok) {
        toast.success(t("saved"));
        if (result.data.locale !== currentLocale) {
          router.replace(pathname, { locale: result.data.locale });
        } else {
          router.refresh();
        }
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
          name="displayName"
          label={t("displayName")}
          autoComplete="name"
        />
        <TextField
          control={form.control}
          name="avatarUrl"
          label={t("avatarUrl")}
          description={t("avatarHint")}
          type="url"
          placeholder="https://"
        />
        <FormField
          control={form.control}
          name="locale"
          render={({ field }) => (
            <FormItem>
              <FormLabel>{t("locale")}</FormLabel>
              <Select value={field.value} onValueChange={field.onChange}>
                <FormControl>
                  <SelectTrigger className="w-full sm:w-56">
                    <SelectValue />
                  </SelectTrigger>
                </FormControl>
                <SelectContent>
                  {LOCALES.map((l) => (
                    <SelectItem key={l} value={l} lang={l}>
                      {tLang(l)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <TranslatedFormMessage />
            </FormItem>
          )}
        />
        <div>
          <Button type="submit" disabled={pending}>
            {pending ? tCommon("saving") : tCommon("save")}
          </Button>
        </div>
      </form>
    </Form>
  );
}
