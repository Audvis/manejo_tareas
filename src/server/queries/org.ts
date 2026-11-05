import "server-only";
import { cache } from "react";
import type { OrgRole } from "@/lib/domain/enums";
import { isValidSlug } from "@/lib/domain/slug";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/server/auth/session";

export type OrgSummary = {
  id: string;
  name: string;
  slug: string;
  default_locale: string;
};

export type OrgContext = { org: OrgSummary; role: OrgRole };

/**
 * design §6.2: the org of the URL plus the caller's role. RLS hides orgs the
 * caller is not a member of, so null means "not found" for the page.
 */
export const getOrgContext = cache(
  async (slug: string): Promise<OrgContext | null> => {
    const normalized = decodeURIComponent(slug).toLowerCase();
    if (!isValidSlug(normalized)) return null;
    const user = await getUser();
    if (!user) return null;
    const supabase = await createClient();
    const { data: org } = await supabase
      .from("organizations")
      .select("id, name, slug, default_locale")
      .eq("slug", normalized)
      .maybeSingle();
    if (!org) return null;
    const { data: member } = await supabase
      .from("organization_members")
      .select("role")
      .eq("organization_id", org.id)
      .eq("user_id", user.id)
      .maybeSingle();
    if (!member) return null;
    return { org, role: member.role };
  },
);

export type Membership = { role: OrgRole; org: OrgSummary };

/** The caller's organizations, alphabetically (org switcher, `/` redirect). */
export const listMyOrgs = cache(async (): Promise<Membership[]> => {
  const user = await getUser();
  if (!user) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("organization_members")
    .select("role, org:organizations!inner(id, name, slug, default_locale)")
    .eq("user_id", user.id);
  return (data ?? [])
    .map((row) => ({ role: row.role, org: row.org as OrgSummary }))
    .sort((a, b) => a.org.name.localeCompare(b.org.name));
});
