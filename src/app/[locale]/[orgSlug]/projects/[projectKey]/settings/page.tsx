import { Archive } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { ArchiveProjectButton } from "@/components/projects/ArchiveProjectButton";
import { ProjectTabs } from "@/components/projects/ProjectHeader";
import { ProjectSettingsForm } from "@/components/projects/ProjectSettingsForm";
import { ProjectStatusesCard } from "@/components/projects/ProjectStatusesCard";
import { CreateTicketDialog } from "@/components/tickets/CreateTicketDialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import { parseProjectKey } from "@/lib/domain/project-key";
import { roleAtLeast } from "@/lib/domain/roles";
import { getOrgContext } from "@/server/queries/org";
import {
  getProjectByKey,
  listMembers,
  listProjectStatuses,
} from "@/server/queries/projects";
import { listParentOptions, listLabels } from "@/server/queries/tickets";

type Params = Promise<{ orgSlug: string; projectKey: string }>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { projectKey } = await params;
  const t = await getTranslations("projects.settings");
  return {
    title: t("title", { key: parseProjectKey(projectKey) ?? projectKey }),
  };
}

export default async function ProjectSettingsPage({
  params,
}: {
  params: Params;
}) {
  const { orgSlug, projectKey } = await params;
  const key = parseProjectKey(projectKey);
  if (!key) notFound();
  const ctx = await getOrgContext(orgSlug);
  if (!ctx) notFound();
  const project = await getProjectByKey(ctx.org.id, key);
  if (!project) notFound();

  const isAdmin = roleAtLeast(ctx.role, "admin");
  const canWrite =
    roleAtLeast(ctx.role, "member") && project.archived_at === null;
  const [t, tProjects, tStatuses, members, statuses, labels, parents] =
    await Promise.all([
      getTranslations("projects.settings"),
      getTranslations("projects"),
      getTranslations("projects.statuses"),
      listMembers(ctx.org.id),
      listProjectStatuses(project.id),
      canWrite ? listLabels(ctx.org.id) : Promise.resolve([]),
      canWrite ? listParentOptions(project.id) : Promise.resolve([]),
    ]);
  const people = members.map((m) => ({
    id: m.id,
    displayName: m.displayName,
    avatarUrl: m.avatarUrl,
  }));

  return (
    <div className="mx-auto grid w-full max-w-3xl gap-6 px-4 py-6 sm:px-6">
      <nav className="text-sm text-muted-foreground">
        <Link
          href={`/${ctx.org.slug}/projects`}
          className="hover:text-foreground"
        >
          {tProjects("title")}
        </Link>
        <span aria-hidden> / </span>
        <span className="text-foreground">{project.name}</span>
      </nav>
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold">
          {t("title", { key: project.key })}
        </h1>
        {canWrite ? (
          <CreateTicketDialog
            orgId={ctx.org.id}
            orgSlug={ctx.org.slug}
            projects={[
              { id: project.id, key: project.key, name: project.name },
            ]}
            defaultProjectId={project.id}
            people={people}
            labels={labels}
            parentsByProject={{ [project.id]: parents }}
          />
        ) : null}
      </header>

      <ProjectTabs
        orgSlug={ctx.org.slug}
        projectKey={project.key}
        active="settings"
      />

      {project.archived_at ? (
        <Alert data-testid="archived-banner">
          <Archive className="size-4" />
          <AlertDescription>{t("archivedBanner")}</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle>{t("general")}</CardTitle>
          {isAdmin ? null : (
            <CardDescription>{t("readOnlyNotice")}</CardDescription>
          )}
        </CardHeader>
        <CardContent>
          <ProjectSettingsForm
            orgId={ctx.org.id}
            project={{
              id: project.id,
              key: project.key,
              name: project.name,
              description: project.description,
              defaultAssigneeId: project.default_assignee_id,
            }}
            people={people}
            canEdit={isAdmin}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{tStatuses("title")}</CardTitle>
          <CardDescription>
            {isAdmin ? tStatuses("description") : tStatuses("readOnly")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ProjectStatusesCard
            orgId={ctx.org.id}
            projectId={project.id}
            statuses={statuses}
            canEdit={isAdmin && project.archived_at === null}
          />
        </CardContent>
      </Card>

      {isAdmin ? (
        <Card>
          <CardHeader>
            <CardTitle>
              {project.archived_at ? t("unarchive") : t("archiveTitle")}
            </CardTitle>
            <CardDescription>
              {project.archived_at
                ? t("unarchiveDescription")
                : t("archiveDescription")}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ArchiveProjectButton
              orgId={ctx.org.id}
              projectId={project.id}
              archived={project.archived_at !== null}
            />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
