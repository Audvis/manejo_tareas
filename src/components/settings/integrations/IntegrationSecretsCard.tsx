"use client";

import { RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useActionRunner } from "@/components/forms/use-action-runner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { IntegrationType } from "@/lib/domain/enums";
import {
  rotateIntegrationSecret,
  setIntegrationSecrets,
} from "@/server/actions/integrations";
import {
  IntegrationSecretDialog,
  type ShownSecret,
} from "./IntegrationSecretDialog";

/**
 * §4.5: secrets are write-only. Sentry takes the Client Secret and an
 * optional API token; generic and logs rotate a generated secret; SNS has none.
 */
export function IntegrationSecretsCard({
  orgId,
  integrationId,
  name,
  type,
  ingestionUrl,
}: {
  orgId: string;
  integrationId: string;
  name: string;
  type: IntegrationType;
  ingestionUrl: string;
}) {
  const t = useTranslations("integrations");
  const tCommon = useTranslations("common");
  const { pending, run } = useActionRunner();
  const [clientSecret, setClientSecret] = useState("");
  const [apiToken, setApiToken] = useState("");
  const [clearToken, setClearToken] = useState(false);
  const [shown, setShown] = useState<ShownSecret | null>(null);

  if (type === "cloudwatch_sns") {
    return (
      <p className="text-sm text-muted-foreground">{t("secrets.snsHint")}</p>
    );
  }

  if (type === "sentry") {
    return (
      <form
        className="grid gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          run(
            () =>
              setIntegrationSecrets({
                orgId,
                integrationId,
                ...(clientSecret.trim()
                  ? { signingSecret: clientSecret.trim() }
                  : {}),
                ...(clearToken
                  ? { apiToken: "" }
                  : apiToken.trim()
                    ? { apiToken: apiToken.trim() }
                    : {}),
              }),
            {
              onSuccess: () => {
                setClientSecret("");
                setApiToken("");
                setClearToken(false);
                toast.success(t("secrets.saved"));
              },
            },
          );
        }}
      >
        <p className="text-sm text-muted-foreground">
          {t("secrets.sentryHint")} {t("secrets.writeOnly")}
        </p>
        <div className="grid gap-2">
          <Label htmlFor="sentry-client-secret">
            {t("secrets.clientSecret")}
          </Label>
          <Input
            id="sentry-client-secret"
            type="password"
            autoComplete="off"
            value={clientSecret}
            placeholder={t("secrets.unchanged")}
            onChange={(e) => setClientSecret(e.target.value)}
          />
        </div>
        <div className="grid gap-2">
          <Label htmlFor="sentry-api-token">{t("secrets.apiToken")}</Label>
          <Input
            id="sentry-api-token"
            type="password"
            autoComplete="off"
            value={apiToken}
            disabled={clearToken}
            placeholder={t("secrets.unchanged")}
            onChange={(e) => setApiToken(e.target.value)}
          />
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={clearToken}
              onCheckedChange={(v) => setClearToken(v === true)}
            />
            {t("secrets.clearApiToken")}
          </label>
        </div>
        <div className="flex justify-end">
          <Button
            type="submit"
            disabled={
              pending ||
              (!clientSecret.trim() && !apiToken.trim() && !clearToken)
            }
          >
            {pending ? tCommon("saving") : tCommon("save")}
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="grid gap-3">
      <p className="text-sm text-muted-foreground">
        {t("secrets.rotateHint")} {t("secrets.writeOnly")}
      </p>
      <div>
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button variant="outline" size="sm" disabled={pending}>
              <RefreshCw className="size-4" />
              {t("secrets.rotate")}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{t("secrets.rotateTitle")}</AlertDialogTitle>
              <AlertDialogDescription>
                {t("secrets.rotateDescription")}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
              <AlertDialogAction
                onClick={() =>
                  run(() => rotateIntegrationSecret({ orgId, integrationId }), {
                    refresh: false,
                    onSuccess: (data) =>
                      setShown({
                        name,
                        secret: data.signingSecret,
                        ingestionUrl,
                      }),
                  })
                }
              >
                {t("secrets.rotate")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
      <IntegrationSecretDialog shown={shown} onClose={() => setShown(null)} />
    </div>
  );
}
