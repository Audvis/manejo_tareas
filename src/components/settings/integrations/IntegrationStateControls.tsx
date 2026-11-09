"use client";

import { Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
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
import { useRouter } from "@/i18n/navigation";
import {
  deleteIntegration,
  setIntegrationEnabled,
} from "@/server/actions/integrations";

/** ING-13 enable/disable toggle. */
export function IntegrationEnabledToggle({
  orgId,
  integrationId,
  enabled,
}: {
  orgId: string;
  integrationId: string;
  enabled: boolean;
}) {
  const t = useTranslations("integrations.general");
  const { pending, run } = useActionRunner();
  return (
    <label className="flex items-start gap-2 text-sm">
      <Checkbox
        checked={enabled}
        disabled={pending}
        data-testid="integration-enabled"
        onCheckedChange={(value) =>
          run(
            () =>
              setIntegrationEnabled({
                orgId,
                integrationId,
                enabled: value === true,
              }),
            {
              onSuccess: (data) =>
                toast.success(
                  t(data.enabled ? "enabledToast" : "disabledToast"),
                ),
            },
          )
        }
      />
      <span className="grid gap-0.5">
        <span className="font-medium">{t("active")}</span>
        <span className="text-xs text-muted-foreground">{t("activeHint")}</span>
      </span>
    </label>
  );
}

/** Soft delete: the URL returns 404, tickets and history stay. */
export function DeleteIntegrationButton({
  orgId,
  orgSlug,
  integrationId,
  name,
}: {
  orgId: string;
  orgSlug: string;
  integrationId: string;
  name: string;
}) {
  const t = useTranslations("integrations.danger");
  const tCommon = useTranslations("common");
  const router = useRouter();
  const { pending, run } = useActionRunner();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="destructive" size="sm" disabled={pending}>
          <Trash2 className="size-4" />
          {t("title")}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("confirmTitle", { name })}</AlertDialogTitle>
          <AlertDialogDescription>{t("description")}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-white hover:bg-destructive/90"
            onClick={() =>
              run(() => deleteIntegration({ orgId, integrationId }), {
                refresh: false,
                onSuccess: () => {
                  toast.success(t("deleted"));
                  router.push(`/${orgSlug}/settings/integrations`);
                },
              })
            }
          >
            {tCommon("delete")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
