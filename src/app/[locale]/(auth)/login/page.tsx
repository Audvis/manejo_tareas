import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { AuthCard } from "@/components/auth/AuthCard";
import { LoginForm } from "@/components/auth/LoginForm";
import { Link } from "@/i18n/navigation";
import { isSafeNext } from "@/lib/domain/safe-next";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("auth.login");
  return { title: t("title") };
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;
  const t = await getTranslations("auth.login");
  const safeNext = isSafeNext(next) ? next : undefined;
  const signupHref = safeNext
    ? { pathname: "/signup", query: { next: safeNext } }
    : "/signup";

  return (
    <AuthCard
      title={t("title")}
      description={t("subtitle")}
      footer={
        <span>
          {t("noAccount")}{" "}
          <Link
            href={signupHref}
            className="font-medium text-foreground underline-offset-4 hover:underline"
          >
            {t("signupLink")}
          </Link>
        </span>
      }
    >
      <LoginForm next={safeNext} linkInvalid={error === "link_invalid"} />
    </AuthCard>
  );
}
