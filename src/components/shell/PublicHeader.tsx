import { Suspense } from "react";
import { Link } from "@/i18n/navigation";
import { LocaleSwitcher } from "./LocaleSwitcher";
import { Logo } from "./Logo";
import { ThemeToggle } from "./ThemeToggle";

/** Header of the public pages (I18N-3): logo, LocaleSwitcher, ThemeToggle. */
export function PublicHeader({ signedIn }: { signedIn: boolean }) {
  return (
    <header className="flex h-14 items-center justify-between border-b px-4 sm:px-6">
      <Link href="/" className="rounded-md outline-offset-4">
        <Logo />
      </Link>
      <div className="flex items-center gap-1">
        <Suspense>
          <LocaleSwitcher signedIn={signedIn} />
        </Suspense>
        <ThemeToggle />
      </div>
    </header>
  );
}
