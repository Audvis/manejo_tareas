import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/auth/AuthCard";
import { OnboardingForm } from "@/components/auth/OnboardingForm";
import { FormAlert } from "@/components/forms/FormAlert";
import { requireUser } from "@/server/auth/require";
import { env } from "@/server/env";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("org.onboarding");
  return { title: t("title") };
}

// Protected by the proxy (§2.5 step 5); requireUser is the server-side check.
export default async function OnboardingPage() {
  const user = await requireUser();
  const t = await getTranslations("org.onboarding");

  return (
    <AuthCard
      title={env.ORG_CREATION_ENABLED ? t("title") : t("disabledTitle")}
      description={env.ORG_CREATION_ENABLED ? t("subtitle") : undefined}
      footer={<span>{t("signedInAs", { email: user.email ?? "" })}</span>}
    >
      {env.ORG_CREATION_ENABLED ? (
        <OnboardingForm />
      ) : (
        <FormAlert messageKey="org.onboarding.disabledDescription" />
      )}
    </AuthCard>
  );
}
