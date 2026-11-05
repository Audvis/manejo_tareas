import { cookies } from "next/headers";
import { redirect } from "@/i18n/navigation";
import { isLocale } from "@/i18n/routing";
import { LAST_ORG_COOKIE } from "@/lib/cookie-names";
import { requireUser } from "@/server/auth/require";
import { getProfile } from "@/server/auth/session";
import { listMyOrgs } from "@/server/queries/org";

// design §6.2/§6.3: last org (if still a member) → first membership →
// onboarding, in the profile's language.
export default async function LocaleHome({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale: urlLocale } = await params;
  await requireUser();
  const [profile, memberships, cookieStore] = await Promise.all([
    getProfile(),
    listMyOrgs(),
    cookies(),
  ]);
  const locale = isLocale(profile?.locale) ? profile.locale : urlLocale;

  const lastSlug = cookieStore.get(LAST_ORG_COOKIE)?.value;
  const target =
    memberships.find((m) => m.org.slug === lastSlug) ?? memberships[0];
  if (!target) redirect({ href: "/onboarding", locale });
  else redirect({ href: `/${target.org.slug}/projects`, locale });
}
