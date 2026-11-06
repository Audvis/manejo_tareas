"use client";

import { useDroppable } from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import type { BoardStatus } from "@/lib/board/cards";
import type { StatusCategory } from "@/lib/domain/enums";
import { cn } from "@/lib/utils";
import { statusLabel } from "./SortableCard";

const DOT: Record<StatusCategory, string> = {
  todo: "bg-muted-foreground/50",
  in_progress: "bg-sky-500",
  done: "bg-emerald-500",
};

export const columnDropId = (statusId: string) => `column:${statusId}`;

export function Column({
  status,
  cardIds,
  total,
  footer,
  children,
}: {
  status: BoardStatus;
  cardIds: string[];
  total: number;
  footer?: ReactNode;
  children: ReactNode;
}) {
  const t = useTranslations("board");
  const tStatus = useTranslations("tickets.status");
  const { setNodeRef, isOver } = useDroppable({
    id: columnDropId(status.id),
    data: { statusId: status.id },
  });
  const label = statusLabel(status, tStatus);

  return (
    <section
      className="flex w-72 shrink-0 flex-col rounded-xl bg-muted/50 sm:w-80"
      aria-label={label}
      data-testid={`column-${status.key}`}
    >
      <header className="flex items-center gap-2 px-3 pt-3 pb-2">
        <span
          aria-hidden
          className={cn("size-2 rounded-full", DOT[status.category])}
        />
        <h2 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
          {label}
        </h2>
        <span
          className="ml-auto rounded-full bg-background px-2 py-0.5 text-xs text-muted-foreground tabular-nums"
          data-testid={`column-count-${status.key}`}
        >
          {total}
        </span>
      </header>
      <SortableContext items={cardIds} strategy={verticalListSortingStrategy}>
        <ol
          ref={setNodeRef}
          className={cn(
            "flex min-h-24 flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2 transition-colors",
            isOver && "rounded-lg bg-primary/5",
          )}
        >
          {children}
          {cardIds.length === 0 ? (
            <li className="flex flex-1 items-center justify-center rounded-lg border border-dashed p-4 text-center text-xs text-muted-foreground">
              {t("empty")}
            </li>
          ) : null}
        </ol>
      </SortableContext>
      {footer ? <div className="px-2 pb-2">{footer}</div> : null}
    </section>
  );
}
