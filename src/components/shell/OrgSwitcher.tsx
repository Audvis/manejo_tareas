"use client";

import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Link, useRouter } from "@/i18n/navigation";
import { LAST_ORG_COOKIE, LAST_ORG_MAX_AGE } from "@/lib/cookie-names";
import type { OrgRole } from "@/lib/domain/enums";

export type OrgOption = { slug: string; name: string; role: OrgRole };

function rememberOrg(slug: string) {
  document.cookie = `${LAST_ORG_COOKIE}=${encodeURIComponent(slug)}; Path=/; Max-Age=${LAST_ORG_MAX_AGE}; SameSite=Lax`;
}

function OrgAvatar({ name }: { name: string }) {
  return (
    <span
      aria-hidden
      className="flex size-6 shrink-0 items-center justify-center rounded bg-muted text-xs font-semibold uppercase"
    >
      {name.slice(0, 1)}
    </span>
  );
}

/** design §6.2 (MT-2): navigates to the org's projects and remembers it. */
export function OrgSwitcher({
  orgs,
  currentSlug,
}: {
  orgs: OrgOption[];
  currentSlug: string;
}) {
  const t = useTranslations("org.switcher");
  const tRole = useTranslations("members.role");
  const router = useRouter();
  const current = orgs.find((o) => o.slug === currentSlug);

  function select(slug: string) {
    rememberOrg(slug);
    router.push(`/${slug}/projects`);
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className="h-9 max-w-56 justify-between gap-2 px-2"
          aria-label={t("label")}
          data-testid="org-switcher"
        >
          <OrgAvatar name={current?.name ?? currentSlug} />
          <span className="truncate font-medium">
            {current?.name ?? currentSlug}
          </span>
          <ChevronsUpDown className="size-4 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        <DropdownMenuLabel>{t("heading")}</DropdownMenuLabel>
        {orgs.map((org) => (
          <DropdownMenuItem
            key={org.slug}
            onSelect={() => select(org.slug)}
            data-testid={`org-option-${org.slug}`}
          >
            <OrgAvatar name={org.name} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate">{org.name}</span>
              <span className="text-xs text-muted-foreground">
                {tRole(org.role)}
              </span>
            </span>
            {org.slug === currentSlug ? <Check className="size-4" /> : null}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/onboarding">
            <Plus className="size-4" />
            {t("create")}
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
