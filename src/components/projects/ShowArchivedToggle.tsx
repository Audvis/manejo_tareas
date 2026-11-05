"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { usePathname, useRouter } from "@/i18n/navigation";

/** `?archived=1` shows archived projects (PROJ-3). */
export function ShowArchivedToggle() {
  const t = useTranslations("projects");
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const checked = searchParams.get("archived") === "1";

  return (
    <div className="flex items-center gap-2">
      <Checkbox
        id="show-archived"
        checked={checked}
        onCheckedChange={(value) =>
          router.replace(value === true ? `${pathname}?archived=1` : pathname)
        }
        data-testid="show-archived"
      />
      <Label htmlFor="show-archived" className="text-sm font-normal">
        {t("showArchived")}
      </Label>
    </div>
  );
}
