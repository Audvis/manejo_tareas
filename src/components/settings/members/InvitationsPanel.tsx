"use client";

import { Check, Copy, MailPlus, X } from "lucide-react";
import { useFormatter, useLocale, useNow, useTranslations } from "next-intl";
import { useState } from "react";
import { toast } from "sonner";
import { useActionRunner } from "@/components/forms/use-action-runner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { INVITABLE_ROLES } from "@/lib/domain/schemas";
import { publicEnv } from "@/lib/env-public";
import {
  createInvitation,
  revokeInvitation,
} from "@/server/actions/invitations";
import type { InvitationView } from "@/server/services/members";

type InvitableRole = (typeof INVITABLE_ROLES)[number];

/** ORG-5: create by email + role, list pending, copy link, revoke. */
export function InvitationsPanel({
  orgId,
  invitations,
}: {
  orgId: string;
  invitations: InvitationView[];
}) {
  const t = useTranslations("invitations.manage");
  const tRole = useTranslations("members.role");
  const locale = useLocale();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const { pending, run } = useActionRunner();
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<InvitableRole>("member");
  const [copied, setCopied] = useState<string | null>(null);

  const linkFor = (token: string) =>
    `${publicEnv.appUrl}/${locale}/invite/${token}`;

  async function copy(id: string, token: string) {
    await navigator.clipboard.writeText(linkFor(token));
    setCopied(id);
    toast.success(t("copied"));
    setTimeout(() => setCopied((c) => (c === id ? null : c)), 1500);
  }

  return (
    <div className="grid gap-4" data-testid="invitations">
      <form
        className="flex flex-wrap items-end gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          run(() => createInvitation({ orgId, email, role }), {
            onSuccess: () => {
              setEmail("");
              toast.success(t("created"));
            },
          });
        }}
      >
        <div className="grid min-w-56 flex-1 gap-1.5">
          <Label htmlFor="invite-email">{t("email")}</Label>
          <Input
            id="invite-email"
            type="email"
            required
            maxLength={254}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder={t("emailPlaceholder")}
            data-testid="invite-email"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="invite-role">{t("role")}</Label>
          <Select
            value={role}
            onValueChange={(v) => setRole(v as InvitableRole)}
          >
            <SelectTrigger
              id="invite-role"
              className="w-40"
              data-testid="invite-role"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {INVITABLE_ROLES.map((r) => (
                <SelectItem key={r} value={r}>
                  {tRole(r)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <Button
          type="submit"
          disabled={pending || !email}
          data-testid="invite-submit"
        >
          <MailPlus className="size-4" />
          {t("submit")}
        </Button>
      </form>

      {invitations.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("empty")}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {invitations.map((inv) => {
            const expired = new Date(inv.expiresAt) <= now;
            return (
              <li
                key={inv.id}
                className="flex flex-wrap items-center gap-3 px-4 py-3"
                data-testid={`invitation-${inv.email}`}
              >
                <div className="grid min-w-0 flex-1">
                  <span className="truncate font-medium">{inv.email}</span>
                  <span
                    className="text-xs text-muted-foreground"
                    suppressHydrationWarning
                  >
                    {expired
                      ? t("expired")
                      : t("expires", {
                          when: format.relativeTime(
                            new Date(inv.expiresAt),
                            now,
                          ),
                        })}
                  </span>
                </div>
                <Badge variant={expired ? "secondary" : "outline"}>
                  {tRole(inv.role)}
                </Badge>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => void copy(inv.id, inv.token)}
                  data-testid={`copy-invite-${inv.email}`}
                >
                  {copied === inv.id ? (
                    <Check className="size-4" />
                  ) : (
                    <Copy className="size-4" />
                  )}
                  {t("copy")}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive"
                  disabled={pending}
                  onClick={() =>
                    run(
                      () => revokeInvitation({ orgId, invitationId: inv.id }),
                      {
                        onSuccess: () => toast.success(t("revoked")),
                      },
                    )
                  }
                  data-testid={`revoke-invite-${inv.email}`}
                >
                  <X className="size-4" />
                  {t("revoke")}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
