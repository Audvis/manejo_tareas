import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { SettingsTabs } from "@/components/settings/SettingsTabs";
import { getOrgContext } from "@/server/queries/org";

/** ORG-3: organization settings (General, Members, API tokens, Integrations). */
export default async function SettingsLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  const ctx = await getOrgContext(orgSlug);
  if (!ctx) notFound();
  const t = await getTranslations("settings");
  return (
    <div className="mx-auto grid w-full max-w-4xl gap-6 px-4 py-6 sm:px-6">
      <header className="grid gap-1">
        <h1 className="text-2xl font-semibold">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("subtitle", { org: ctx.org.name })}
        </p>
      </header>
      <SettingsTabs orgSlug={ctx.org.slug} />
      {children}
    </div>
  );
}
