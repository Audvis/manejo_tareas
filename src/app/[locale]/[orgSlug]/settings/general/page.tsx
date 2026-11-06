import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { DeleteOrgButton } from "@/components/settings/general/DeleteOrgCard";
import { OrgGeneralForm } from "@/components/settings/general/OrgGeneralForm";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { roleAtLeast } from "@/lib/domain/roles";
import { getOrgContext } from "@/server/queries/org";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("settings");
  return { title: `${t("title")} · ${t("tabs.general")}` };
}

export default async function SettingsGeneralPage({
  params,
}: {
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  const ctx = await getOrgContext(orgSlug);
  if (!ctx) notFound();
  const t = await getTranslations("settings");
  const isAdmin = roleAtLeast(ctx.role, "admin");

  return (
    <div className="grid gap-6">
      <Card>
        <CardHeader>
          <CardTitle>{t("general.title")}</CardTitle>
          {isAdmin ? null : (
            <CardDescription>{t("general.readOnly")}</CardDescription>
          )}
        </CardHeader>
        <CardContent>
          <OrgGeneralForm
            org={{
              id: ctx.org.id,
              name: ctx.org.name,
              slug: ctx.org.slug,
              defaultLocale: ctx.org.default_locale,
            }}
            canEdit={isAdmin}
          />
        </CardContent>
      </Card>
      {ctx.role === "owner" ? (
        <Card className="border-destructive/40" data-testid="danger-zone">
          <CardHeader>
            <CardTitle className="text-destructive">
              {t("danger.title")}
            </CardTitle>
            <CardDescription>{t("danger.description")}</CardDescription>
          </CardHeader>
          <CardContent>
            <DeleteOrgButton orgId={ctx.org.id} slug={ctx.org.slug} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
