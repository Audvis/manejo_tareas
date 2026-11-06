"use client";

import { useFormatter, useTranslations } from "next-intl";
import type { Breadcrumb } from "@/lib/errors/event-view";
import { cn } from "@/lib/utils";

const LEVEL_DOT: Record<string, string> = {
  error: "bg-red-500",
  fatal: "bg-red-700",
  warning: "bg-amber-500",
  info: "bg-sky-500",
  debug: "bg-muted-foreground/50",
};

/** Vertical timeline of the events that led to the error. */
export function Breadcrumbs({ items }: { items: Breadcrumb[] }) {
  const t = useTranslations("errorsPanel");
  const format = useFormatter();
  if (items.length === 0) return null;
  return (
    <ol className="relative grid gap-3 border-l pl-4" data-testid="breadcrumbs">
      {items.map((crumb, i) => {
        const level = crumb.level ?? "info";
        const levelKey = `level.${level}`;
        return (
          <li key={i} className="relative grid gap-0.5 text-xs">
            <span
              aria-hidden
              className={cn(
                "absolute top-1 -left-[1.3rem] size-2.5 rounded-full ring-2 ring-background",
                LEVEL_DOT[level] ?? LEVEL_DOT.info,
              )}
            />
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">
                {crumb.category ?? crumb.type ?? "-"}
              </span>
              <span className="text-muted-foreground">
                {t.has(levelKey) ? t(levelKey) : level}
              </span>
              {crumb.timestamp ? (
                <time
                  dateTime={crumb.timestamp}
                  className="ml-auto font-mono text-muted-foreground tabular-nums"
                >
                  {format.dateTime(new Date(crumb.timestamp), {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                    fractionalSecondDigits: 3,
                  })}
                </time>
              ) : null}
            </div>
            {crumb.message ? (
              <p className="font-mono break-all">{crumb.message}</p>
            ) : null}
            {crumb.data ? (
              <p className="font-mono break-all text-muted-foreground">
                {Object.entries(crumb.data)
                  .map(
                    ([k, v]) =>
                      `${k}=${typeof v === "string" ? v : JSON.stringify(v)}`,
                  )
                  .join(" ")}
              </p>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
