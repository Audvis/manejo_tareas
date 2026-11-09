"use client";

import { Ban, KeyRound, Pencil } from "lucide-react";
import { useFormatter, useNow, useTranslations } from "next-intl";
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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { renameToken, revokeToken } from "@/server/actions/tokens";
import type { ApiTokenView } from "@/server/queries/tokens";

type Status = "active" | "expired" | "revoked";

function statusOf(token: ApiTokenView, now: Date): Status {
  if (token.revokedAt) return "revoked";
  if (token.expiresAt && new Date(token.expiresAt) <= now) return "expired";
  return "active";
}

const STATUS_VARIANT = {
  active: "default",
  expired: "secondary",
  revoked: "outline",
} as const;

/** TOK-2/3/4: list with prefix, creator, dates and status; rename, revoke. */
export function TokenList({
  orgId,
  tokens,
}: {
  orgId: string;
  tokens: ApiTokenView[];
}) {
  const t = useTranslations("tokens");
  const tCommon = useTranslations("common");
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const { pending, run } = useActionRunner();
  const [renaming, setRenaming] = useState<ApiTokenView | null>(null);
  const [name, setName] = useState("");

  const date = (value: string) =>
    format.dateTime(new Date(value), { dateStyle: "medium" });

  if (tokens.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-6 py-10 text-center">
        <KeyRound className="size-6 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      </div>
    );
  }

  return (
    <>
      <ul className="divide-y rounded-lg border" data-testid="token-list">
        {tokens.map((token) => {
          const status = statusOf(token, now);
          return (
            <li
              key={token.id}
              className="flex flex-wrap items-center gap-3 px-4 py-3"
              data-testid={`token-${token.name}`}
            >
              <div className="grid min-w-0 flex-1 gap-0.5">
                <span className="flex items-center gap-2 truncate font-medium">
                  {token.name}
                  <Badge
                    variant={STATUS_VARIANT[status]}
                    className="font-normal"
                  >
                    {t(`status.${status}`)}
                  </Badge>
                </span>
                <code className="font-mono text-xs text-muted-foreground">
                  {`mt_${token.prefix}_…`}
                </code>
                <span
                  className="text-xs text-muted-foreground"
                  suppressHydrationWarning
                >
                  {t("meta", {
                    creator: token.creatorName ?? t("unknownCreator"),
                    created: date(token.createdAt),
                  })}
                  {" · "}
                  {token.lastUsedAt
                    ? t("lastUsed", {
                        when: format.relativeTime(
                          new Date(token.lastUsedAt),
                          now,
                        ),
                      })
                    : t("neverUsed")}
                  {" · "}
                  {token.expiresAt
                    ? t("expires", { date: date(token.expiresAt) })
                    : t("noExpiry")}
                </span>
              </div>
              {status === "revoked" ? null : (
                <div className="flex gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={pending}
                    onClick={() => {
                      setName(token.name);
                      setRenaming(token);
                    }}
                    data-testid={`rename-token-${token.name}`}
                  >
                    <Pencil className="size-4" />
                    {t("rename")}
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-destructive"
                        disabled={pending}
                        data-testid={`revoke-token-${token.name}`}
                      >
                        <Ban className="size-4" />
                        {t("revoke")}
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>
                          {t("revokeTitle", { name: token.name })}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                          {t("revokeDescription")}
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>
                          {tCommon("cancel")}
                        </AlertDialogCancel>
                        <AlertDialogAction
                          className="bg-destructive text-white hover:bg-destructive/90"
                          onClick={() =>
                            run(
                              () => revokeToken({ orgId, tokenId: token.id }),
                              { onSuccess: () => toast.success(t("revoked")) },
                            )
                          }
                          data-testid="confirm-revoke-token"
                        >
                          {t("revoke")}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <Dialog
        open={renaming !== null}
        onOpenChange={(open) => !open && setRenaming(null)}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("renameTitle")}</DialogTitle>
          </DialogHeader>
          <form
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (!renaming) return;
              run(() => renameToken({ orgId, tokenId: renaming.id, name }), {
                onSuccess: () => {
                  setRenaming(null);
                  toast.success(t("renamed"));
                },
              });
            }}
          >
            <div className="grid gap-2">
              <Label htmlFor="rename-token">{t("name")}</Label>
              <Input
                id="rename-token"
                value={name}
                maxLength={80}
                required
                autoFocus
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setRenaming(null)}
              >
                {tCommon("cancel")}
              </Button>
              <Button type="submit" disabled={pending || !name.trim()}>
                {tCommon("save")}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
