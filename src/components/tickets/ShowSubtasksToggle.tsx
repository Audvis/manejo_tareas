"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { usePathname, useRouter } from "@/i18n/navigation";

/** `?subtasks=1` shows subtasks on the board and in the list (hidden by default). */
export function ShowSubtasksToggle() {
  const t = useTranslations("tickets.subtasks");
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  const checked = searchParams.get("subtasks") === "1";

  return (
    <div className="flex items-center gap-2">
      <Checkbox
        id="show-subtasks"
        checked={checked}
        onCheckedChange={(value) => {
          const next = new URLSearchParams(searchParams.toString());
          if (value === true) next.set("subtasks", "1");
          else next.delete("subtasks");
          next.delete("page");
          const qs = next.toString();
          router.replace(qs ? `${pathname}?${qs}` : pathname, {
            scroll: false,
          });
        }}
        data-testid="show-subtasks"
      />
      <Label
        htmlFor="show-subtasks"
        className="text-sm font-normal whitespace-nowrap"
      >
        {t("show")}
      </Label>
    </div>
  );
}
