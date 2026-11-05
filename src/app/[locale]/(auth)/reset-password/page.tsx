import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/auth/AuthCard";
import { ResetPasswordForm } from "@/components/auth/ResetPasswordForm";
import { FormAlert } from "@/components/forms/FormAlert";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { getUser } from "@/server/auth/session";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.reset");
  return { title: t("title") };
}

// Reached from the recovery email through /auth/confirm, which signs the user in.
export default async function ResetPasswordPage() {
  const t = await getTranslations("auth");
  const user = await getUser();
  return (
    <AuthCard title={t("reset.title")} description={t("reset.subtitle")}>
      {user ? (
        <ResetPasswordForm />
      ) : (
        <div className="grid gap-4">
          <FormAlert messageKey="auth.reset.noSession" />
          <Button asChild variant="outline">
            <Link href="/forgot-password">{t("forgot.submit")}</Link>
          </Button>
        </div>
      )}
    </AuthCard>
  );
}
