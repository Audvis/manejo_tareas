"use client";

import { KeyRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { useForm, useWatch } from "react-hook-form";
import { applyFieldErrors, TextField } from "@/components/forms/fields";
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
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useRouter } from "@/i18n/navigation";
import { createTokenSchema, TOKEN_EXPIRY_DAYS } from "@/lib/domain/schemas";
import { createToken, type CreatedToken } from "@/server/actions/tokens";
import { TokenSecretDialog } from "./TokenSecretDialog";

const NEVER = "never";

/** TOK-1: name + optional expiry; the secret opens in TokenSecretDialog. */
export function CreateTokenDialog({ orgId }: { orgId: string }) {
  const t = useTranslations("tokens");
  const tCommon = useTranslations("common");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<CreatedToken | null>(null);
  const [pending, startTransition] = useTransition();
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const form = useForm({
    resolver: i18nZodResolver(createTokenSchema),
    defaultValues: { orgId, name: "", expiresInDays: 90 as number | null },
  });
  const expiresInDays = useWatch({
    control: form.control,
    name: "expiresInDays",
  });

  const onSubmit = form.handleSubmit((values) => {
    setErrorKey(null);
    startTransition(async () => {
      const result = await createToken(values);
      if (result.ok) {
        setOpen(false);
        form.reset();
        setCreated(result.data);
        router.refresh();
        return;
      }
      if (!applyFieldErrors(form, result.error.fieldErrors)) {
        setErrorKey(result.error.messageKey);
      }
    });
  });

  return (
    <>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button size="sm" data-testid="new-token">
            <KeyRound className="size-4" />
            {t("create")}
          </Button>
        </DialogTrigger>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("createTitle")}</DialogTitle>
            <DialogDescription>{t("createDescription")}</DialogDescription>
          </DialogHeader>
          <Form {...form}>
            <form onSubmit={onSubmit} className="grid gap-4" noValidate>
              <FormAlert messageKey={errorKey} />
              <TextField
                control={form.control}
                name="name"
                label={t("name")}
                placeholder={t("namePlaceholder")}
                maxLength={80}
                autoFocus
                data-testid="token-name"
              />
              <div className="grid gap-2">
                <Label htmlFor="token-expiry">{t("expiry")}</Label>
                <Select
                  value={expiresInDays === null ? NEVER : String(expiresInDays)}
                  onValueChange={(v) =>
                    form.setValue(
                      "expiresInDays",
                      v === NEVER ? null : Number(v),
                    )
                  }
                >
                  <SelectTrigger id="token-expiry" data-testid="token-expiry">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TOKEN_EXPIRY_DAYS.map((days) => (
                      <SelectItem key={days} value={String(days)}>
                        {t("expiryDays", { days })}
                      </SelectItem>
                    ))}
                    <SelectItem value={NEVER}>{t("expiryNever")}</SelectItem>
                  </SelectContent>
                </Select>
              </div>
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
                  data-testid="create-token-submit"
                >
                  {pending ? tCommon("creating") : t("submit")}
                </Button>
              </DialogFooter>
            </form>
          </Form>
        </DialogContent>
      </Dialog>
      <TokenSecretDialog token={created} onClose={() => setCreated(null)} />
    </>
  );
}
