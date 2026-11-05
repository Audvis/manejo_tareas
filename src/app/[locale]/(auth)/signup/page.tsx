import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/auth/AuthCard";
import { SignupForm } from "@/components/auth/SignupForm";
import { Link } from "@/i18n/navigation";
import { isSafeNext } from "@/lib/domain/safe-next";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.signup");
  return { title: t("title") };
}

export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const { next } = await searchParams;
  const t = await getTranslations("auth.signup");
  const safeNext = isSafeNext(next) ? next : undefined;
  const loginHref = safeNext
    ? { pathname: "/login", query: { next: safeNext } }
    : "/login";

  return (
    <AuthCard
      title={t("title")}
      description={t("subtitle")}
      footer={
        <span>
          {t("haveAccount")}{" "}
          <Link
            href={loginHref}
            className="font-medium text-foreground underline-offset-4 hover:underline"
          >
            {t("loginLink")}
          </Link>
        </span>
      }
    >
      <SignupForm next={safeNext} />
    </AuthCard>
  );
}
