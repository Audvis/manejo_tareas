import "server-only";
import type { AppShellProps } from "@/components/shell/AppShell";
import { getProfile } from "@/server/auth/session";
import { listMyOrgs } from "./org";
import { listProjects } from "./projects";

/** Everything AppShell needs for one org, or null when signed out. */
export async function loadShell(
  orgId: string,
  orgSlug: string,
): Promise<Omit<AppShellProps, "children"> | null> {
  const [profile, memberships, projects] = await Promise.all([
    getProfile(),
    listMyOrgs(),
    listProjects(orgId),
  ]);
  if (!profile) return null;
  return {
    orgId,
    orgSlug,
    orgs: memberships.map((m) => ({
      slug: m.org.slug,
      name: m.org.name,
      role: m.role,
    })),
    projects: projects.map((p) => ({ key: p.key, name: p.name })),
    user: {
      id: profile.id,
      displayName: profile.display_name,
      email: profile.email,
      avatarUrl: profile.avatar_url,
    },
  };
}
