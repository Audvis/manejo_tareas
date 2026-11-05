import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { AppShell } from "@/components/shell/AppShell";
import { OrgProvider } from "@/components/shell/OrgProvider";
import { requireUser } from "@/server/auth/require";
import { getOrgContext } from "@/server/queries/org";
import { loadShell } from "@/server/queries/shell";

// design §6.2: the org comes from the URL; RLS hides non-member orgs → 404.
export default async function OrgLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ orgSlug: string }>;
}) {
  const { orgSlug } = await params;
  await requireUser();
  const ctx = await getOrgContext(orgSlug);
  if (!ctx) notFound();
  const shell = await loadShell(ctx.org.id, ctx.org.slug);
  if (!shell) notFound();

  return (
    <OrgProvider
      value={{
        org: { id: ctx.org.id, name: ctx.org.name, slug: ctx.org.slug },
        role: ctx.role,
      }}
    >
      <AppShell {...shell}>{children}</AppShell>
    </OrgProvider>
  );
}
