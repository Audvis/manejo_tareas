import { Archive, KanbanSquare, List, Settings } from "lucide-react";
import { getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

export type ProjectView = "board" | "list" | "settings";

/** Board / List / Settings tabs of a project. */
export async function ProjectTabs({
  orgSlug,
  projectKey,
  active,
}: {
  orgSlug: string;
  projectKey: string;
  active: ProjectView;
}) {
  const t = await getTranslations("projects.nav");
  const base = `/${orgSlug}/projects/${projectKey}`;
  const tabs = [
    { view: "board" as const, icon: KanbanSquare },
    { view: "list" as const, icon: List },
    { view: "settings" as const, icon: Settings },
  ];
  return (
    <nav
      aria-label={t("label")}
      className="flex gap-1 border-b text-sm"
      data-testid="project-tabs"
    >
      {tabs.map(({ view, icon: Icon }) => (
        <Link
          key={view}
          href={`${base}/${view}`}
          aria-current={active === view ? "page" : undefined}
          className={cn(
            "-mb-px flex items-center gap-1.5 border-b-2 border-transparent px-3 py-2 text-muted-foreground hover:text-foreground",
            active === view && "border-primary font-medium text-foreground",
          )}
        >
          <Icon aria-hidden className="size-4" />
          {t(view)}
        </Link>
      ))}
    </nav>
  );
}

export async function ProjectHeader({
  orgSlug,
  project,
  active,
  actions,
}: {
  orgSlug: string;
  project: { key: string; name: string; archivedAt: string | null };
  active: ProjectView;
  actions?: ReactNode;
}) {
  const t = await getTranslations("projects");
  return (
    <div className="grid gap-3 px-4 pt-6 sm:px-6">
      <nav className="text-sm text-muted-foreground">
        <Link href={`/${orgSlug}/projects`} className="hover:text-foreground">
          {t("title")}
        </Link>
        <span aria-hidden> / </span>
        <span className="text-foreground">{project.name}</span>
      </nav>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <Badge variant="outline" className="font-mono">
            {project.key}
          </Badge>
          {project.name}
        </h1>
        {actions ? (
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        ) : null}
      </div>
      {project.archivedAt ? (
        <Alert data-testid="archived-banner">
          <Archive className="size-4" />
          <AlertDescription>{t("settings.archivedBanner")}</AlertDescription>
        </Alert>
      ) : null}
      <ProjectTabs orgSlug={orgSlug} projectKey={project.key} active={active} />
    </div>
  );
}
