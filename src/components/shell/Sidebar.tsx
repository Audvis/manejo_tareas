"use client";

import { FolderKanban, ListTodo, Settings } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";
import { useOrg } from "./OrgProvider";
import { projectChipStyle } from "./project-color";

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
    "group/nav relative flex items-center gap-2.5 rounded-lg px-2.5 py-2 font-medium text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-foreground";
  const activeClass =
    "bg-sidebar-accent text-sidebar-accent-foreground shadow-sm before:absolute before:inset-y-2 before:-left-3 before:w-1 before:rounded-r-full before:bg-brand hover:bg-sidebar-accent hover:text-sidebar-accent-foreground";

  return (
    <nav
      aria-label={t("sidebar.label")}
      className="flex flex-col gap-0.5 px-3 pt-1 pb-4 text-sm"
    >
      <Link
        href={projectsHref}
        className={cn(item, pathname === projectsHref && activeClass)}
      >
        <FolderKanban className="size-4" />
        {t("nav.projects")}
      </Link>
      <Link
        href={issuesHref}
        className={cn(item, pathname === issuesHref && activeClass)}
        data-testid="nav-issues"
      >
        <ListTodo className="size-4" />
        {t("nav.issues")}
      </Link>
      <Link
        href={`${settingsHref}/${role === "admin" || role === "owner" ? "general" : "members"}`}
        className={cn(
          item,
          pathname.startsWith(`${settingsHref}/`) && activeClass,
        )}
        data-testid="nav-settings"
      >
        <Settings className="size-4" />
        {t("nav.settings")}
      </Link>
      <p className="mt-6 mb-1 px-2.5 text-[0.7rem] font-semibold tracking-wider text-muted-foreground/80 uppercase">
        {t("sidebar.projectsHeading")}
      </p>
      {projects.length === 0 ? (
        <p className="px-2.5 py-1.5 text-muted-foreground">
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
                item,
                "font-normal",
                active && cn(activeClass, "font-medium"),
              )}
            >
              <span
                className="flex h-5 min-w-9 shrink-0 items-center justify-center rounded-md project-chip px-1 font-mono text-[0.65rem] font-semibold"
                style={projectChipStyle(project.key)}
              >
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
