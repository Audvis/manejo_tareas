import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { InvitationsPanel } from "@/components/settings/members/InvitationsPanel";
import { MembersTable } from "@/components/settings/members/MembersTable";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { roleAtLeast } from "@/lib/domain/roles";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/server/auth/session";
import { getOrgContext } from "@/server/queries/org";
import { listMembers } from "@/server/queries/projects";
import { listInvitations } from "@/server/services/members";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings");
  return { title: `${t("title")} · ${t("tabs.members")}` };
}

/** ORG-4/5: members with role management, and invitations for admins. */
export default async function SettingsMembersPage({
  params,
}: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  const ctx = await getOrgContext(orgSlug);
  if (!ctx) notFound();
  const isAdmin = roleAtLeast(ctx.role, "admin");
  const supabase = await createClient();
  const [t, user, members, invitations] = await Promise.all([
    getTranslations("settings.members"),
    getUser(),
    listMembers(ctx.org.id),
    isAdmin
      ? listInvitations(supabase, { orgId: ctx.org.id, actorKind: "user" })
      : Promise.resolve([]),
  ]);
  if (!user) notFound();

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{t("title", { count: members.length })}</CardTitle>
          <CardDescription>
            {isAdmin ? t("descriptionAdmin") : t("description")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <MembersTable
            orgId={ctx.org.id}
            members={members}
            currentUserId={user.id}
            myRole={ctx.role}
          />
        </CardContent>
      </Card>
      {isAdmin ? (
        <Card>
          <CardHeader>
            <CardTitle>{t("invitationsTitle")}</CardTitle>
            <CardDescription>{t("invitationsDescription")}</CardDescription>
          </CardHeader>
          <CardContent>
            <InvitationsPanel orgId={ctx.org.id} invitations={invitations} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
