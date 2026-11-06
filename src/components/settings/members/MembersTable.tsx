"use client";

import { Crown, LogOut, UserMinus } from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { useActionRunner } from "@/components/forms/use-action-runner";
import { UserAvatar } from "@/components/shell/UserAvatar";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useRouter } from "@/i18n/navigation";
import { ORG_ROLES, type OrgRole } from "@/lib/domain/enums";
import { roleAtLeast } from "@/lib/domain/roles";
import {
  changeMemberRole,
  leaveOrganization,
  removeMember,
  transferOwnership,
} from "@/server/actions/members";

export type MemberRow = {
  id: string;
  displayName: string;
  email: string;
  avatarUrl: string | null;
  role: OrgRole;
};

function Confirm({
  trigger,
  title,
  description,
  confirmLabel,
  onConfirm,
  destructive,
}: {
  trigger: ReactNode;
  title: string;
  description: string;
  confirmLabel: string;
  onConfirm: () => void;
  destructive?: boolean;
}) {
  const tCommon = useTranslations("common");
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{tCommon("cancel")}</AlertDialogCancel>
          <AlertDialogAction
            className={
              destructive
                ? "bg-destructive text-white hover:bg-destructive/90"
                : undefined
            }
            onClick={onConfirm}
            data-testid="confirm-action"
          >
            {confirmLabel}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * ORG-4: controls are enabled per the caller's role for UX; the database
 * (RLS + last-owner trigger) stays authoritative and its errors are toasts.
 */
export function MembersTable({
  orgId,
  members,
  currentUserId,
  myRole,
}: {
  orgId: string;
  members: MemberRow[];
  currentUserId: string;
  myRole: OrgRole;
}) {
  const t = useTranslations("members");
  const { pending, run } = useActionRunner();
  const router = useRouter();
  const isAdmin = roleAtLeast(myRole, "admin");
  const isOwner = myRole === "owner";

  return (
    <ul className="divide-y rounded-lg border" data-testid="members-table">
      {members.map((m) => {
        const self = m.id === currentUserId;
        // Admins manage non-owners; owners manage everyone (§5.1).
        const canManage = (isAdmin && m.role !== "owner") || isOwner;
        const roles = ORG_ROLES.filter((r) => r !== "owner" || isOwner);
        return (
          <li
            key={m.id}
            className="flex flex-wrap items-center gap-3 px-4 py-3"
            data-testid={`member-${m.email}`}
          >
            <UserAvatar
              name={m.displayName}
              url={m.avatarUrl}
              className="size-9"
            />
            <div className="grid min-w-0 flex-1">
              <span className="flex items-center gap-2 truncate font-medium">
                {m.displayName}
                {self ? (
                  <Badge variant="secondary" className="font-normal">
                    {t("you")}
                  </Badge>
                ) : null}
              </span>
              <span className="truncate text-sm text-muted-foreground">
                {m.email}
              </span>
            </div>
            {canManage ? (
              <Select
                value={m.role}
                disabled={pending}
                onValueChange={(role) =>
                  run(() =>
                    changeMemberRole({
                      orgId,
                      userId: m.id,
                      role: role as OrgRole,
                    }),
                  )
                }
              >
                <SelectTrigger
                  className="w-40"
                  aria-label={t("roleFor", { name: m.displayName })}
                  data-testid={`role-${m.email}`}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {roles.map((r) => (
                    <SelectItem key={r} value={r}>
                      {t(`role.${r}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <Badge variant="outline" className="w-40 justify-center">
                {t(`role.${m.role}`)}
              </Badge>
            )}
            <div className="flex w-full justify-end gap-1 sm:w-auto">
              {isOwner && !self && m.role !== "owner" ? (
                <Confirm
                  trigger={
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={pending}
                      data-testid={`transfer-${m.email}`}
                    >
                      <Crown className="size-4" />
                      {t("transfer")}
                    </Button>
                  }
                  title={t("transferTitle", { name: m.displayName })}
                  description={t("transferDescription")}
                  confirmLabel={t("transfer")}
                  onConfirm={() =>
                    run(() => transferOwnership({ orgId, userId: m.id }))
                  }
                />
              ) : null}
              {self ? (
                <Confirm
                  trigger={
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={pending}
                      data-testid="leave-org"
                    >
                      <LogOut className="size-4" />
                      {t("leave")}
                    </Button>
                  }
                  title={t("leaveTitle")}
                  description={t("leaveDescription")}
                  confirmLabel={t("leave")}
                  destructive
                  onConfirm={() =>
                    run(() => leaveOrganization({ orgId }), {
                      onSuccess: () => router.replace("/"),
                    })
                  }
                />
              ) : canManage ? (
                <Confirm
                  trigger={
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive"
                      disabled={pending}
                      data-testid={`remove-${m.email}`}
                    >
                      <UserMinus className="size-4" />
                      {t("remove")}
                    </Button>
                  }
                  title={t("removeTitle", { name: m.displayName })}
                  description={t("removeDescription")}
                  confirmLabel={t("remove")}
                  destructive
                  onConfirm={() =>
                    run(() => removeMember({ orgId, userId: m.id }))
                  }
                />
              ) : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
