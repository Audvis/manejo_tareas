import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { cookies } from "next/headers";
import { AccountForm } from "@/components/account/AccountForm";
import { AppShell } from "@/components/shell/AppShell";
import { PublicHeader } from "@/components/shell/PublicHeader";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { isLocale, routing } from "@/i18n/routing";
import { LAST_ORG_COOKIE } from "@/lib/cookie-names";
import { requireUser } from "@/server/auth/require";
import { getProfile } from "@/server/auth/session";
import { listMyOrgs } from "@/server/queries/org";
import { loadShell } from "@/server/queries/shell";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("account");
  return { title: t("title") };
}

// design §6.3: the app shell of the last org, or PublicHeader without orgs.
export default async function AccountPage() {
  await requireUser();
  const [t, profile, memberships, cookieStore] = await Promise.all([
    getTranslations("account"),
    getProfile(),
    listMyOrgs(),
    cookies(),
  ]);
  if (!profile) return null;

  const lastSlug = cookieStore.get(LAST_ORG_COOKIE)?.value;
  const membership =
    memberships.find((m) => m.org.slug === lastSlug) ?? memberships[0];
  const shell = membership
    ? await loadShell(membership.org.id, membership.org.slug)
    : null;

  const content = (
    <div className="mx-auto w-full max-w-2xl px-4 py-8 sm:px-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-xl">
            <h1>{t("title")}</h1>
          </CardTitle>
          <CardDescription>{t("subtitle")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-6">
          <div className="grid gap-1 text-sm">
            <span className="font-medium">{t("email")}</span>
            <span className="text-muted-foreground">{profile.email}</span>
          </div>
          <AccountForm
            defaults={{
              displayName: profile.display_name,
              avatarUrl: profile.avatar_url ?? "",
              locale: isLocale(profile.locale)
                ? profile.locale
                : routing.defaultLocale,
            }}
          />
        </CardContent>
      </Card>
    </div>
  );

  if (shell) return <AppShell {...shell}>{content}</AppShell>;
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader signedIn />
      <main className="flex-1">{content}</main>
    </div>
  );
}
