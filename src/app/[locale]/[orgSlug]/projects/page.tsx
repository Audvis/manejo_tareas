import { Settings } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CreateProjectDialog } from "@/components/projects/CreateProjectDialog";
import { ShowArchivedToggle } from "@/components/projects/ShowArchivedToggle";
import { CreateTicketDialog } from "@/components/tickets/CreateTicketDialog";
import { PriorityIcon } from "@/components/tickets/PriorityIcon";
import { StatusBadge } from "@/components/tickets/TicketDetail";
import { TicketTypeIcon } from "@/components/tickets/TicketTypeIcon";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { projectChipStyle } from "@/components/shell/project-color";
import { Link } from "@/i18n/navigation";
import { roleAtLeast } from "@/lib/domain/roles";
import { getOrgContext } from "@/server/queries/org";
import {
  countOpenTickets,
  listMembers,
  listProjects,
} from "@/server/queries/projects";
import {
  listParentOptionsByProject,
  listLabels,
  listRecentTickets,
} from "@/server/queries/tickets";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("projects");
  return { title: t("title") };
}

export default async function ProjectsPage({
  params,
  searchParams,
}: {
  params: Promise<{ orgSlug: string }>;
  searchParams: Promise<{ archived?: string }>;
}) {
  const [{ orgSlug }, { archived }] = await Promise.all([params, searchParams]);
  const ctx = await getOrgContext(orgSlug);
  if (!ctx) notFound();
  const { org, role } = ctx;
  const showArchived = archived === "1";
  const isAdmin = roleAtLeast(role, "admin");
  const canWrite = roleAtLeast(role, "member");

  const projects = await listProjects(org.id, showArchived);
  const active = projects.filter((p) => p.archived_at === null);
  const [t, openCounts, recent, members, labels, parents] = await Promise.all([
    getTranslations("projects"),
    countOpenTickets(projects.map((p) => p.id)),
    listRecentTickets(projects.map((p) => p.id)),
    canWrite ? listMembers(org.id) : Promise.resolve([]),
    canWrite ? listLabels(org.id) : Promise.resolve([]),
    canWrite
      ? listParentOptionsByProject(active.map((p) => p.id))
      : Promise.resolve({}),
  ]);

  return (
    <div className="mx-auto grid w-full max-w-6xl grid-cols-1 gap-6 px-4 py-6 sm:px-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="grid gap-1">
          <h1 className="text-3xl font-semibold tracking-tight">
            {t("title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {t("subtitle", { org: org.name })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Suspense>
            <ShowArchivedToggle />
          </Suspense>
          {canWrite ? (
            <CreateTicketDialog
              orgId={org.id}
              orgSlug={org.slug}
              projects={active.map((p) => ({
                id: p.id,
                key: p.key,
                name: p.name,
              }))}
              people={members.map((m) => ({
                id: m.id,
                displayName: m.displayName,
                avatarUrl: m.avatarUrl,
              }))}
              labels={labels}
              parentsByProject={parents}
              triggerVariant="outline"
            />
          ) : null}
          {isAdmin ? <CreateProjectDialog orgId={org.id} /> : null}
        </div>
      </header>

      {projects.length === 0 ? (
        <Card className="border-dashed">
          <CardHeader className="items-center text-center">
            <CardTitle>{t("empty")}</CardTitle>
            <CardDescription>
              {isAdmin ? t("emptyAdmin") : t("emptyMember")}
            </CardDescription>
          </CardHeader>
        </Card>
      ) : (
        <div
          className="grid grid-cols-1 gap-4 lg:grid-cols-2"
          data-testid="project-list"
        >
          {projects.map((project) => {
            const tickets = recent[project.id] ?? [];
            return (
              <Card
                key={project.id}
                data-testid={`project-${project.key}`}
                className="group/project relative min-w-0 gap-4 overflow-hidden transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-xl hover:shadow-primary/5"
                style={projectChipStyle(project.key)}
              >
                <div
                  aria-hidden
                  className="absolute inset-x-0 top-0 h-1 project-tint opacity-80"
                />
                <CardHeader className="flex flex-row items-start justify-between gap-3">
                  <div className="grid min-w-0 gap-1">
                    <CardTitle className="flex min-w-0 items-center gap-3 text-base">
                      <span className="flex h-9 min-w-9 shrink-0 items-center justify-center rounded-xl project-tint px-1.5 font-mono text-xs font-bold text-white shadow-md shadow-black/10">
                        {project.key}
                      </span>
                      <Link
                        href={`/${org.slug}/projects/${project.key}/board`}
                        className="min-w-0 truncate hover:underline"
                        data-testid={`project-board-${project.key}`}
                      >
                        {project.name}
                      </Link>
                      {project.archived_at ? (
                        <Badge variant="secondary">{t("archivedBadge")}</Badge>
                      ) : null}
                    </CardTitle>
                    <CardDescription className="line-clamp-2">
                      {project.description ??
                        t("openTickets", {
                          count: openCounts.get(project.id) ?? 0,
                        })}
                    </CardDescription>
                    {project.description ? (
                      <span className="text-xs text-muted-foreground">
                        {t("openTickets", {
                          count: openCounts.get(project.id) ?? 0,
                        })}
                      </span>
                    ) : null}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="shrink-0"
                    asChild
                  >
                    <Link
                      href={`/${org.slug}/projects/${project.key}/settings`}
                      aria-label={t("settingsLink")}
                    >
                      <Settings className="size-4" />
                    </Link>
                  </Button>
                </CardHeader>
                <CardContent className="grid min-w-0 grid-cols-1 gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-xs font-medium text-muted-foreground">
                      {t("recent")}
                    </p>
                    {tickets.length > 0 ? (
                      <Link
                        href={`/${org.slug}/projects/${project.key}/list`}
                        className="shrink-0 text-xs font-medium text-primary hover:underline"
                        data-testid={`project-list-${project.key}`}
                      >
                        {t("viewAll")}
                      </Link>
                    ) : null}
                  </div>
                  {tickets.length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      {t("noTickets")}
                    </p>
                  ) : (
                    <ul className="min-w-0 divide-y divide-border/70 overflow-hidden rounded-xl border border-border/70 bg-muted/20">
                      {tickets.map((ticket) => (
                        <li key={ticket.id} className="min-w-0">
                          <Link
                            href={`/${org.slug}/browse/${ticket.key}`}
                            className="flex min-w-0 items-center gap-2 px-3 py-2 text-sm transition-colors hover:bg-accent/70"
                          >
                            <TicketTypeIcon type={ticket.type} />
                            <span className="min-w-16 shrink-0 font-mono text-xs whitespace-nowrap text-muted-foreground">
                              {ticket.key}
                            </span>
                            <span className="min-w-0 flex-1 truncate">
                              {ticket.title}
                            </span>
                            <PriorityIcon priority={ticket.priority} />
                            <StatusBadge
                              statusKey={ticket.statusKey}
                              name={null}
                              category={ticket.statusCategory}
                            />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
