"use client";

import { useSortable } from "@dnd-kit/sortable";
import { MoreHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import type { MouseEvent } from "react";
import { TicketCard } from "@/components/tickets/TicketCard";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useRouter } from "@/i18n/navigation";
import type { BoardStatus, TicketCardData } from "@/lib/board/cards";
import { cn } from "@/lib/utils";

export function statusLabel(
  status: Pick<BoardStatus, "key" | "name">,
  t: ReturnType<typeof useTranslations>,
): string {
  return status.name ?? (t.has(status.key) ? t(status.key) : status.key);
}

/**
 * A draggable card. The menu holds a status select, the keyboard and
 * screen-reader alternative to drag and drop (QUAL-5).
 */
export function SortableCard({
  card,
  href,
  statuses,
  pending,
  onMoveTo,
  shouldSuppressClick,
}: {
  card: TicketCardData;
  href: string;
  statuses: BoardStatus[];
  pending: boolean;
  onMoveTo: (card: TicketCardData, statusKey: string) => void;
  shouldSuppressClick: () => boolean;
}) {
  const t = useTranslations("board");
  const tStatus = useTranslations("tickets.status");
  const router = useRouter();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: card.id, data: { statusId: card.statusId } });

  function onClickCapture(event: MouseEvent) {
    if (shouldSuppressClick()) {
      event.preventDefault();
      event.stopPropagation();
    }
  }

  return (
    <li
      ref={setNodeRef}
      style={{
        transform: transform
          ? `translate3d(${transform.x}px, ${transform.y}px, 0)`
          : undefined,
        transition,
      }}
      className={cn(
        "touch-none list-none rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring",
        isDragging && "opacity-40",
        pending && "animate-pulse",
      )}
      onClickCapture={onClickCapture}
      {...attributes}
      {...listeners}
      aria-roledescription={t("draggable")}
      aria-label={t("cardLabel", { key: card.key, title: card.title })}
    >
      <TicketCard
        card={card}
        href={href}
        menu={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-7 opacity-60 group-hover/card:opacity-100 focus-visible:opacity-100"
                aria-label={t("cardMenu", { key: card.key })}
                onPointerDown={(e) => e.stopPropagation()}
                onKeyDown={(e) => e.stopPropagation()}
                data-testid={`card-menu-${card.key}`}
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuItem onSelect={() => router.push(href)}>
                {t("open")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="text-xs text-muted-foreground">
                {t("moveTo")}
              </DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={card.statusKey}
                onValueChange={(key) => {
                  if (key !== card.statusKey) onMoveTo(card, key);
                }}
              >
                {statuses.map((status) => (
                  <DropdownMenuRadioItem
                    key={status.id}
                    value={status.key}
                    data-testid={`move-${card.key}-${status.key}`}
                  >
                    {statusLabel(status, tStatus)}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />
    </li>
  );
}
