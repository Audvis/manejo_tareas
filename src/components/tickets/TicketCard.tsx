"use client";

import { Siren } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { UserAvatar } from "@/components/shell/UserAvatar";
import { Link } from "@/i18n/navigation";
import type { TicketCardData } from "@/lib/board/cards";
import { cn } from "@/lib/utils";
import { PriorityIcon } from "./PriorityIcon";
import { TicketTypeIcon } from "./TicketTypeIcon";

/** Board card (VIEW-2): key, title, type, priority, assignee, labels, errors. */
export function TicketCard({
  card,
  href,
  menu,
  dragging,
  className,
}: {
  card: TicketCardData;
  href?: string;
  menu?: ReactNode;
  dragging?: boolean;
  className?: string;
}) {
  const t = useTranslations("tickets");
  const tBoard = useTranslations("board");
  const format = useFormatter();
  const done = card.statusCategory === "done";

  const title = (
    <span
      className={cn(
        "line-clamp-3 text-sm leading-snug font-medium break-words",
        done && "text-muted-foreground line-through decoration-1",
      )}
    >
      {card.title}
    </span>
  );

  return (
    <div
      className={cn(
        "group/card relative grid gap-2.5 rounded-xl border border-border/70 bg-card p-3 text-card-foreground shadow-xs transition-all duration-150 hover:-translate-y-px hover:border-primary/30 hover:shadow-lg hover:shadow-primary/8",
        dragging && "scale-[1.02] rotate-2 shadow-2xl ring-2 ring-primary/50",
        className,
      )}
      data-testid={`card-${card.key}`}
      data-status={card.statusKey}
    >
      <div className="flex items-start gap-2">
        {href ? (
          <Link
            href={href}
            scroll={false}
            className="min-w-0 flex-1 rounded-sm outline-offset-2 after:absolute after:inset-0 after:content-['']"
            draggable={false}
          >
            {title}
          </Link>
        ) : (
          <div className="min-w-0 flex-1">{title}</div>
        )}
        {menu ? <div className="relative z-10 -mt-1 -mr-1">{menu}</div> : null}
      </div>

      {card.labels.length > 0 ? (
        <div className="flex flex-wrap gap-1">
          {card.labels.slice(0, 4).map((label) => (
            <span
              key={label.id}
              className="inline-flex items-center gap-1 rounded-sm bg-muted px-1.5 py-0.5 text-[0.7rem] text-muted-foreground"
            >
              <span
                aria-hidden
                className="size-1.5 rounded-full bg-muted-foreground/50"
                style={
                  label.color ? { backgroundColor: label.color } : undefined
                }
              />
              {label.name}
            </span>
          ))}
          {card.labels.length > 4 ? (
            <span className="text-[0.7rem] text-muted-foreground">
              {tBoard("moreLabels", { count: card.labels.length - 4 })}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <TicketTypeIcon type={card.type} />
        <span className="sr-only">{t(`type.${card.type}`)}</span>
        <span className="font-mono">{card.key}</span>
        {card.type === "subtask" && card.parentKey ? (
          <span
            className="truncate rounded-sm bg-muted px-1.5 py-0.5 font-mono text-[0.7rem]"
            title={t("subtasks.parentOf", { key: card.parentKey })}
            data-testid="card-parent"
          >
            <span className="sr-only">
              {t("subtasks.parentOf", { key: card.parentKey })}
            </span>
            <span aria-hidden>{card.parentKey}</span>
          </span>
        ) : null}
        {card.errorCount ? (
          <span
            className="inline-flex items-center gap-1 rounded-sm bg-red-500/10 px-1.5 py-0.5 font-medium text-red-700 dark:text-red-300"
            title={tBoard("errorCount", { count: card.errorCount })}
            data-testid="error-badge"
          >
            <Siren aria-hidden className="size-3" />
            {format.number(card.errorCount, { notation: "compact" })}
            <span className="sr-only">
              {tBoard("errorCount", { count: card.errorCount })}
            </span>
          </span>
        ) : null}
        <span className="ml-auto flex items-center gap-1.5">
          <PriorityIcon priority={card.priority} />
          <span className="sr-only">{t(`priority.${card.priority}`)}</span>
          {card.assigneeName ? (
            <span title={card.assigneeName}>
              <UserAvatar
                name={card.assigneeName}
                url={card.assigneeAvatarUrl}
                className="size-6"
              />
              <span className="sr-only">{card.assigneeName}</span>
            </span>
          ) : (
            <span
              className="inline-flex size-6 items-center justify-center rounded-full border border-dashed text-[0.6rem]"
              title={t("unassigned")}
            >
              <span className="sr-only">{t("unassigned")}</span>
            </span>
          )}
        </span>
      </div>
    </div>
  );
}
