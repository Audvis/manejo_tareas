"use client";

import { Maximize2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetTitle,
} from "@/components/ui/sheet";
import { Link, usePathname, useRouter } from "@/i18n/navigation";

/**
 * design §10 VIEW-6: board and list open the ticket detail in a Sheet when
 * `?selected=KEY` is present, so the view is deep-linkable.
 */
export function TicketSheet({
  ticketKey,
  orgSlug,
  children,
}: {
  ticketKey: string;
  orgSlug: string;
  children: ReactNode;
}) {
  const t = useTranslations("tickets.sheet");
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  function close() {
    const next = new URLSearchParams(searchParams.toString());
    next.delete("selected");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  return (
    <Sheet open onOpenChange={(open) => (open ? undefined : close())}>
      <SheetContent
        side="right"
        className="w-full gap-0 overflow-y-auto p-0 sm:max-w-3xl xl:max-w-5xl"
        data-testid="ticket-sheet"
      >
        <SheetTitle className="sr-only">{ticketKey}</SheetTitle>
        <SheetDescription className="sr-only">
          {t("description")}
        </SheetDescription>
        <div className="flex justify-end px-4 pt-3 pr-12 sm:px-6 sm:pr-12">
          <Button variant="ghost" size="sm" asChild>
            <Link
              href={`/${orgSlug}/browse/${ticketKey}`}
              data-testid="open-full"
            >
              <Maximize2 className="size-4" />
              {t("openFull")}
            </Link>
          </Button>
        </div>
        {children}
      </SheetContent>
    </Sheet>
  );
}
