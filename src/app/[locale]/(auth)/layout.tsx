import type { ReactNode } from "react";
import { AuthHero } from "@/components/auth/AuthHero";
import { PublicHeader } from "@/components/shell/PublicHeader";
import { getUser } from "@/server/auth/session";

// design §6.3 (I18N-3): login, sign-up, reset, onboarding, and invitation pages
// share a header with the language switcher.
export default async function AuthLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await getUser();
  return (
    <div className="relative isolate flex min-h-screen flex-col overflow-hidden bg-background">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-aurora"
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 -z-10 bg-dots [mask-image:radial-gradient(ellipse_at_center,black,transparent_75%)]"
      />
      <PublicHeader signedIn={Boolean(user)} />
      <main className="mx-auto grid w-full max-w-6xl flex-1 items-start gap-10 px-4 pt-6 pb-10 sm:items-center sm:px-8 lg:grid-cols-2 lg:pb-16">
        <AuthHero />
        <div className="flex justify-center">{children}</div>
      </main>
    </div>
  );
}
