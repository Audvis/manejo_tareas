import { MailOpen } from "lucide-react";
import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AcceptInvitationButton } from "@/components/auth/AcceptInvitationButton";
import { AuthCard } from "@/components/auth/AuthCard";
import { FormAlert } from "@/components/forms/FormAlert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/server/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("invitations");
  return { title: t("title") };
}

const STATUSES = [
  "valid",
  "expired",
  "revoked",
  "accepted",
  "invalid",
] as const;
type PreviewStatus = (typeof STATUSES)[number];

// design §6.1 (AUTH-7, AC 9): public page backed by invitation_preview, which
// returns only the org name, role, masked email, and status.
export default async function InvitePage({
  params,
}: {
  params: Promise<{ locale: string; token: string }>;
}) {
  const { locale, token } = await params;
  const t = await getTranslations("invitations");
  const tRole = await getTranslations("members.role");
  const supabase = await createClient();
  const [user, preview] = await Promise.all([
    getUser(),
    token.length <= 128
      ? supabase.rpc("invitation_preview", { p_token: token }).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  const row = preview.data;
  const status: PreviewStatus =
    row && (STATUSES as readonly string[]).includes(row.status)
      ? (row.status as PreviewStatus)
      : "invalid";
  const next = `/${locale}/invite/${encodeURIComponent(token)}`;

  if (status !== "valid" || !row) {
    return (
      <AuthCard title={t("title")}>
        <FormAlert messageKey={`invitations.status.${status}`} />
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title={t("joinOrg", { org: row.org_name })}
      description={t("forEmail", { email: row.email_masked })}
    >
      <div className="grid gap-4">
        <div className="flex items-center gap-3 rounded-md border bg-muted/40 p-3">
          <MailOpen className="size-5 text-muted-foreground" aria-hidden />
          <Badge variant="secondary" data-testid="invite-role">
            {t("asRole", { role: tRole(row.role) })}
          </Badge>
        </div>
        {user ? (
          <AcceptInvitationButton token={token} />
        ) : (
          <div className="grid gap-2 sm:grid-cols-2">
            <Button asChild>
              <Link href={{ pathname: "/login", query: { next } }}>
                {t("signInToAccept")}
              </Link>
            </Button>
            <Button asChild variant="outline">
              <Link href={{ pathname: "/signup", query: { next } }}>
                {t("signUpToAccept")}
              </Link>
            </Button>
          </div>
        )}
      </div>
    </AuthCard>
  );
}
