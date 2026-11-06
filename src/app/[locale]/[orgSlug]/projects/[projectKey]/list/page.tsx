import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ListView } from "@/components/list/ListView";
import { ProjectHeader } from "@/components/projects/ProjectHeader";
import { parseProjectKey } from "@/lib/domain/project-key";
import { getOrgContext } from "@/server/queries/org";
import { getProjectByKey } from "@/server/queries/projects";

type Params = Promise<{ orgSlug: string; projectKey: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { projectKey } = await params;
  const t = await getTranslations("list");
  return {
    title: `${parseProjectKey(projectKey) ?? projectKey} · ${t("title")}`,
  };
}

/** design §10 project list view (VIEW-4/5, AC 18). */
export default async function ProjectListPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Search;
}) {
  const [{ orgSlug, projectKey }, search] = await Promise.all([
    params,
    searchParams,
  ]);
  const key = parseProjectKey(projectKey);
  if (!key) notFound();
  const ctx = await getOrgContext(orgSlug);
  if (!ctx) notFound();
  const project = await getProjectByKey(ctx.org.id, key);
  if (!project) notFound();

  return (
    <div className="grid gap-4">
      <ProjectHeader
        orgSlug={ctx.org.slug}
        project={{
          key: project.key,
          name: project.name,
          archivedAt: project.archived_at,
        }}
        active="list"
      />
      <ListView
        ctx={ctx}
        project={{ id: project.id }}
        basePath={`/${ctx.org.slug}/projects/${project.key}/list`}
        searchParams={search}
      />
    </div>
  );
}
