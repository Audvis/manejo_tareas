"use client";

import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

/**
 * ORG-3 settings tabs. Tokens (FEAT-005) and Integrations (FEAT-006) add
 * their entries to TABS when those pages exist.
 */
const TABS = ["general", "members"] as const;

export function SettingsTabs({ orgSlug }: { orgSlug: string }) {
  const t = useTranslations("settings.tabs");
  const pathname = usePathname();
  return (
    <nav
      aria-label={t("label")}
      className="flex gap-1 border-b text-sm"
      data-testid="settings-tabs"
    >
      {TABS.map((tab) => {
        const href = `/${orgSlug}/settings/${tab}`;
        const active = pathname === href;
        return (
          <Link
            key={tab}
            href={href}
            aria-current={active ? "page" : undefined}
            className={cn(
              "-mb-px border-b-2 border-transparent px-3 py-2 text-muted-foreground hover:text-foreground",
              active && "border-primary font-medium text-foreground",
            )}
          >
            {t(tab)}
          </Link>
        );
      })}
    </nav>
  );
}
