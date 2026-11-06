"use client";

import { FolderKanban, ListTodo, Settings } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { useOrg } from "./OrgProvider";

export type SidebarProject = { key: string; name: string };

export function Sidebar({
  orgSlug,
  projects,
}: {
  orgSlug: string;
  projects: SidebarProject[];
}) {
  const t = useTranslations("shell");
  const pathname = usePathname();
  const { role } = useOrg();
  const projectsHref = `/${orgSlug}/projects`;
  const issuesHref = `/${orgSlug}/issues`;
  const settingsHref = `/${orgSlug}/settings`;
  const item =
    "flex items-center gap-2 rounded-md px-2 py-1.5 font-medium hover:bg-accent";

  return (
    <nav
      aria-label={t("sidebar.label")}
      className="flex flex-col gap-1 p-3 text-sm"
    >
      <Link
        href={projectsHref}
        className={cn(item, pathname === projectsHref && "bg-accent")}
      >
        <FolderKanban className="size-4" />
        {t("nav.projects")}
      </Link>
      <Link
        href={issuesHref}
        className={cn(item, pathname === issuesHref && "bg-accent")}
        data-testid="nav-issues"
      >
        <ListTodo className="size-4" />
        {t("nav.issues")}
      </Link>
      <Link
        href={`${settingsHref}/${role === "admin" || role === "owner" ? "general" : "members"}`}
        className={cn(
          item,
          pathname.startsWith(`${settingsHref}/`) && "bg-accent",
        )}
        data-testid="nav-settings"
      >
        <Settings className="size-4" />
        {t("nav.settings")}
      </Link>
      <p className="mt-4 px-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {t("sidebar.projectsHeading")}
      </p>
      {projects.length === 0 ? (
        <p className="px-2 py-1.5 text-muted-foreground">
          {t("sidebar.noProjects")}
        </p>
      ) : (
        projects.map((project) => {
          const href = `/${orgSlug}/projects/${project.key}/board`;
          const active = pathname.startsWith(
            `/${orgSlug}/projects/${project.key}/`,
          );
          return (
            <Link
              key={project.key}
              href={href}
              className={cn(
                "flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-accent",
                active && "bg-accent font-medium",
              )}
            >
              <span className="w-12 shrink-0 font-mono text-xs text-muted-foreground">
                {project.key}
              </span>
              <span className="truncate">{project.name}</span>
            </Link>
          );
        })
      )}
    </nav>
  );
}
