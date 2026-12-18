import { Suspense, type ReactNode } from "react";
import { NotificationBell } from "@/components/notifications/NotificationBell";
import { Link } from "@/i18n/navigation";
import { LocaleSwitcher } from "./LocaleSwitcher";
import { Logo } from "./Logo";
import { MobileNav } from "./MobileNav";
import { OrgSwitcher, type OrgOption } from "./OrgSwitcher";
import { Sidebar, type SidebarProject } from "./Sidebar";
import { ThemeToggle } from "./ThemeToggle";
import { TicketKeyJump } from "./TicketKeyJump";
import { UserMenu } from "./UserMenu";

export type AppShellProps = {
  orgId: string;
  orgSlug: string;
  orgs: OrgOption[];
  projects: SidebarProject[];
  user: {
    id: string;
    displayName: string;
    email: string;
    avatarUrl: string | null;
  };
  children: ReactNode;
};

/**
 * design §10 app shell: sidebar with projects, top bar with OrgSwitcher,
 * ticket-key jump, LocaleSwitcher, ThemeToggle, and UserMenu.
 */
export function AppShell({
  orgId,
  orgSlug,
  orgs,
  projects,
  user,
  children,
}: AppShellProps) {
  const sidebar = <Sidebar orgSlug={orgSlug} projects={projects} />;
  return (
    <div className="flex min-h-screen">
      <aside className="hidden w-60 shrink-0 border-r bg-muted/30 md:flex md:flex-col">
        <div className="flex h-14 items-center border-b px-4">
          <Link
            href={`/${orgSlug}/projects`}
            className="rounded-md outline-offset-4"
          >
            <Logo />
          </Link>
        </div>
        {sidebar}
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b bg-background/95 px-3 backdrop-blur sm:px-4">
          <MobileNav>{sidebar}</MobileNav>
          <OrgSwitcher orgs={orgs} currentSlug={orgSlug} />
          <div className="flex flex-1 justify-end gap-1 sm:justify-center">
            <div className="hidden w-full max-w-64 sm:block">
              <TicketKeyJump orgSlug={orgSlug} />
            </div>
          </div>
          <div className="flex items-center gap-1">
            <Suspense>
              <LocaleSwitcher signedIn />
            </Suspense>
            <ThemeToggle />
            <NotificationBell
              orgId={orgId}
              orgSlug={orgSlug}
              userId={user.id}
            />
            <UserMenu
              displayName={user.displayName}
              email={user.email}
              avatarUrl={user.avatarUrl}
            />
          </div>
        </header>
        <main id="main" className="flex-1">
          {children}
        </main>
      </div>
    </div>
  );
}
