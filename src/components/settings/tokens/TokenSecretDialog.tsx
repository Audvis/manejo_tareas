"use client";

import { Check, Copy, TriangleAlert } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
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
import { publicEnv } from "@/lib/env-public";
import type { CreatedToken } from "@/server/actions/tokens";

/**
 * TOK-1: the only time the full token is visible. It lives in client state
 * until the dialog closes and is never fetched again.
 */
export function TokenSecretDialog({
  token,
  onClose,
}: {
  token: CreatedToken | null;
  onClose: () => void;
}) {
  const t = useTranslations("tokens.secret");
  const [copied, setCopied] = useState(false);

  async function copy(value: string) {
    await navigator.clipboard.writeText(value);
    setCopied(true);
    toast.success(t("copied"));
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <Dialog
      open={token !== null}
      onOpenChange={(open) => {
        if (!open) {
          setCopied(false);
          onClose();
        }
      }}
    >
      <DialogContent
        className="sm:max-w-xl"
        data-testid="token-secret-dialog"
        onInteractOutside={(e) => e.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>{t("title", { name: token?.name ?? "" })}</DialogTitle>
          <DialogDescription>{t("description")}</DialogDescription>
        </DialogHeader>
        <Alert variant="destructive">
          <TriangleAlert className="size-4" />
          <AlertTitle>{t("warningTitle")}</AlertTitle>
          <AlertDescription>{t("warning")}</AlertDescription>
        </Alert>
        {token ? (
          <div className="grid gap-3">
            <div className="flex items-center gap-2">
              <code
                className="min-w-0 flex-1 rounded-md border bg-muted px-3 py-2 font-mono text-xs break-all select-all"
                data-testid="token-secret"
              >
                {token.token}
              </code>
              <Button
                variant="outline"
                size="sm"
                onClick={() => void copy(token.token)}
                data-testid="copy-token"
              >
                {copied ? (
                  <Check className="size-4" />
                ) : (
                  <Copy className="size-4" />
                )}
                {t("copy")}
              </Button>
            </div>
            <div className="grid gap-1 text-xs text-muted-foreground">
              <span>{t("usage")}</span>
              <code className="rounded-md border bg-muted px-3 py-2 font-mono break-all">
                {`${publicEnv.appUrl}/api/mcp`}
                <br />
                {`Authorization: Bearer mt_${token.prefix}_…`}
              </code>
            </div>
          </div>
        ) : null}
        <DialogFooter>
          <Button onClick={onClose} data-testid="token-secret-done">
            {t("done")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
