"use client";

import { TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { CopyField } from "./CopyField";

export type ShownSecret = {
  name: string;
  secret: string;
  ingestionUrl: string;
};

/**
 * ING-1: the only time a generated signing secret is visible. It lives in
 * client state until the dialog closes and is never fetched again.
 */
export function IntegrationSecretDialog({
  shown,
  onClose,
}: {
  shown: ShownSecret | null;
  onClose: () => void;
}) {
  const t = useTranslations("integrations");
  return (
    <Dialog open={shown !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className="sm:max-w-xl"
        data-testid="integration-secret-dialog"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>
            {t("secret.title", { name: shown?.name ?? "" })}
          </DialogTitle>
          <DialogDescription>{t("secret.description")}</DialogDescription>
        </DialogHeader>
        <Alert variant="destructive">
          <TriangleAlert className="size-4" />
          <AlertTitle>{t("secret.warningTitle")}</AlertTitle>
          <AlertDescription>{t("secret.warning")}</AlertDescription>
        </Alert>
        {shown ? (
          <div className="grid gap-3 text-sm">
            <CopyField value={shown.secret} testId="integration-secret" />
            <span className="text-muted-foreground">{t("ingestionUrl")}</span>
            <CopyField value={shown.ingestionUrl} />
          </div>
        ) : null}
        <DialogFooter>
          <Button onClick={onClose} data-testid="integration-secret-done">
            {t("secret.done")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
