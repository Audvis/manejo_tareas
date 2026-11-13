"use client";

import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { usePathname, useRouter } from "@/i18n/navigation";
import { showSubtasks } from "@/lib/domain/subtasks";

/** `?subtasks=1` shows subtasks on the board and in the list (hidden by default). */
export function ShowSubtasksToggle() {
  const t = useTranslations("tickets.subtasks");
  const pathname = usePathname();
  const router = useRouter();
  const searchParams = useSearchParams();
  // A `type` filter that includes subtask shows them too (list): the box is
  // then checked and locked, matching what the view shows.
  const types = (searchParams.get("type") ?? "")
    .split(",")
    .map((s) => s.trim());
  const byType = types.includes("subtask");
  const checked = showSubtasks({
    subtasks: searchParams.get("subtasks"),
    types,
  });

  return (
    <div className="flex items-center gap-2">
      <Checkbox
        id="show-subtasks"
        checked={checked}
        disabled={byType}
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
