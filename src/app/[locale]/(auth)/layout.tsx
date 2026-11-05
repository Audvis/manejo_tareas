import type { ReactNode } from "react";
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
    <div className="flex min-h-screen flex-col bg-muted/30">
      <PublicHeader signedIn={Boolean(user)} />
      <main className="flex flex-1 items-start justify-center px-4 py-10 sm:items-center">
        {children}
      </main>
    </div>
  );
}
