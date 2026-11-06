import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ListView } from "@/components/list/ListView";
import { getOrgContext } from "@/server/queries/org";

type Search = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("list");
  return { title: t("issuesTitle") };
}

/** design §10 cross-project list ("Issues"). */
export default async function IssuesPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgSlug: string }>;
  searchParams: Search;
}) {
  const [{ orgSlug }, search] = await Promise.all([params, searchParams]);
  const ctx = await getOrgContext(orgSlug);
  if (!ctx) notFound();
  const t = await getTranslations("list");

  return (
    <div className="grid gap-4">
      <header className="grid gap-1 px-4 pt-6 sm:px-6">
        <h1 className="text-2xl font-semibold">{t("issuesTitle")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("issuesSubtitle", { org: ctx.org.name })}
        </p>
      </header>
      <ListView
        ctx={ctx}
        basePath={`/${ctx.org.slug}/issues`}
        searchParams={search}
      />
    </div>
  );
}
