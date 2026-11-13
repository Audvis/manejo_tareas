"use client";

import {
  closestCorners,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { arrayMove, sortableKeyboardCoordinates } from "@dnd-kit/sortable";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { TicketCard } from "@/components/tickets/TicketCard";
import { Button } from "@/components/ui/button";
import { Link, usePathname } from "@/i18n/navigation";
import {
  compareCards,
  DONE_PAGE_SIZE,
  fetchBoardColumns,
  type BoardColumnData,
  type BoardStatus,
  type TicketCardData,
} from "@/lib/board/cards";
import { createClient } from "@/lib/supabase/client";
import { moveTicket } from "@/server/actions/tickets";
import { Column, columnDropId } from "./Column";
import { SortableCard, statusLabel } from "./SortableCard";
import { useBoardRealtime } from "./useBoardRealtime";

type Placement = {
  statusId: string;
  afterId: string | null;
  beforeId: string | null;
};

function toMap(columns: BoardColumnData[]): Map<string, TicketCardData> {
  const map = new Map<string, TicketCardData>();
  for (const column of columns) {
    for (const card of column.cards) map.set(card.id, card);
  }
  return map;
}

function serverTotals(columns: BoardColumnData[]): Map<string, number> {
  // Cards beyond the loaded ones (capped done columns).
  return new Map(
    columns.map((c) => [c.status.id, c.total - c.cards.length] as const),
  );
}

/**
 * design §10 board (VIEW-1…3): optimistic moves are an overlay on top of the
 * server order, so a rejected move reverts by dropping the overlay.
 */
export function Board({
  orgId,
  projectId,
  columns: initialColumns,
  doneLimit,
  includeSubtasks,
}: {
  orgId: string;
  projectId: string;
  columns: BoardColumnData[];
  doneLimit: number;
  /** `?subtasks=1`: subtasks are hidden by default. */
  includeSubtasks: boolean;
}) {
  const t = useTranslations("board");
  const tAll = useTranslations();
  const tStatus = useTranslations("tickets.status");
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const statuses: BoardStatus[] = useMemo(
    () => initialColumns.map((c) => c.status),
    [initialColumns],
  );
  const [cards, setCards] = useState(() => toMap(initialColumns));
  const [hidden, setHidden] = useState(() => serverTotals(initialColumns));
  const [source, setSource] = useState(initialColumns);
  if (source !== initialColumns) {
    // New server payload (router.refresh, navigation): adopt it.
    setSource(initialColumns);
    setCards(toMap(initialColumns));
    setHidden(serverTotals(initialColumns));
  }

  const [pending, setPending] = useState<Map<string, Placement>>(
    () => new Map(),
  );
  // Mirrors read by realtime callbacks outside render.
  const pendingIds = useRef(new Set<string>());
  const cardsRef = useRef(cards);
  useEffect(() => {
    cardsRef.current = cards;
  }, [cards]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const lastDragEnd = useRef(0);

  const columns = useMemo(() => {
    const byStatus = new Map<string, TicketCardData[]>(
      statuses.map((s) => [s.id, []]),
    );
    for (const card of cards.values()) {
      if (pending.has(card.id)) continue;
      byStatus.get(card.statusId)?.push(card);
    }
    for (const list of byStatus.values()) list.sort(compareCards);
    for (const [id, place] of pending) {
      const card = cards.get(id);
      const list = byStatus.get(place.statusId);
      if (!card || !list) continue;
      let index = list.length;
      const after = place.afterId
        ? list.findIndex((c) => c.id === place.afterId)
        : -1;
      const before = place.beforeId
        ? list.findIndex((c) => c.id === place.beforeId)
        : -1;
      if (after >= 0) index = after + 1;
      else if (before >= 0) index = before;
      list.splice(index, 0, card);
    }
    return statuses.map((status) => ({
      status,
      cards: byStatus.get(status.id) ?? [],
    }));
  }, [cards, pending, statuses]);

  const columnOf = useCallback(
    (cardId: string) =>
      columns.find((c) => c.cards.some((card) => card.id === cardId)),
    [columns],
  );

  const resync = useCallback(() => {
    void fetchBoardColumns(
      createClient(),
      projectId,
      statuses,
      doneLimit,
      includeSubtasks,
    )
      .then((fresh) => {
        setCards(toMap(fresh));
        setHidden(serverTotals(fresh));
      })
      .catch(() => {
        // Keep the current view; the next event or refresh repairs it.
      });
  }, [projectId, statuses, doneLimit, includeSubtasks]);

  useBoardRealtime(projectId, {
    has: (id) => cardsRef.current.has(id),
    isPending: (id) => pendingIds.current.has(id),
    upsert: (card) =>
      setCards((prev) => {
        if (card.type === "subtask" && !includeSubtasks) return prev;
        const next = new Map(prev);
        next.set(card.id, card);
        return next;
      }),
    remove: (id) =>
      setCards((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Map(prev);
        next.delete(id);
        return next;
      }),
    resync,
  });

  async function move(
    card: TicketCardData,
    status: BoardStatus,
    afterId: string | null,
    beforeId: string | null,
  ) {
    pendingIds.current.add(card.id);
    setPending((prev) =>
      new Map(prev).set(card.id, { statusId: status.id, afterId, beforeId }),
    );
    try {
      const result = await moveTicket({
        orgId,
        ticketId: card.id,
        statusKey: status.key,
        afterId,
        beforeId,
      });
      if (result.ok) {
        setCards((prev) => {
          const current = prev.get(card.id) ?? card;
          const next = new Map(prev);
          next.set(card.id, {
            ...current,
            statusId: status.id,
            statusKey: status.key,
            statusCategory: status.category,
            rank: result.data.rank,
            updatedAt: new Date().toISOString(),
          });
          return next;
        });
        if (result.data.openSubtasks > 0) {
          toast.warning(
            tAll("tickets.subtasks.closeWarning", {
              key: card.key,
              count: result.data.openSubtasks,
            }),
          );
        }
      } else {
        const key = result.error.messageKey;
        toast.error(tAll.has(key) ? tAll(key) : tAll("errors.internal_error"));
      }
    } catch {
      // Network drop or a stale action after a deploy: dropping the overlay
      // (finally) reverts the card; resync repairs events ignored meanwhile.
      toast.error(t("moveFailed"));
      resync();
    } finally {
      pendingIds.current.delete(card.id);
      setPending((prev) => {
        const next = new Map(prev);
        next.delete(card.id);
        return next;
      });
    }
  }

  function moveToBottom(card: TicketCardData, statusKey: string) {
    const target = columns.find((c) => c.status.key === statusKey);
    if (!target) return;
    const others = target.cards.filter((c) => c.id !== card.id);
    void move(card, target.status, others.at(-1)?.id ?? null, null);
  }

  function onDragStart(event: DragStartEvent) {
    setActiveId(String(event.active.id));
  }

  function onDragEnd(event: DragEndEvent) {
    lastDragEnd.current = Date.now();
    setActiveId(null);
    const { active, over } = event;
    if (!over) return;
    const activeKey = String(active.id);
    const card = cards.get(activeKey);
    const from = columnOf(activeKey);
    if (!card || !from) return;

    const overId = String(over.id);
    const overStatusId =
      (over.data.current?.statusId as string | undefined) ??
      columnOf(overId)?.status.id;
    const target = columns.find((c) => c.status.id === overStatusId);
    if (!target) return;

    let ordered: TicketCardData[];
    if (target.status.id === from.status.id) {
      const oldIndex = from.cards.findIndex((c) => c.id === activeKey);
      const newIndex =
        overId === columnDropId(target.status.id)
          ? from.cards.length - 1
          : from.cards.findIndex((c) => c.id === overId);
      if (newIndex < 0 || newIndex === oldIndex) return;
      ordered = arrayMove(from.cards, oldIndex, newIndex);
    } else {
      const list = target.cards.filter((c) => c.id !== activeKey);
      let index = list.length;
      const overIndex = list.findIndex((c) => c.id === overId);
      if (overIndex >= 0) {
        const translated = active.rect.current.translated;
        const below =
          translated !== null &&
          translated.top + translated.height / 2 >
            over.rect.top + over.rect.height / 2;
        index = below ? overIndex + 1 : overIndex;
      }
      ordered = [...list.slice(0, index), card, ...list.slice(index)];
    }
    const position = ordered.findIndex((c) => c.id === activeKey);
    void move(
      card,
      target.status,
      ordered[position - 1]?.id ?? null,
      ordered[position + 1]?.id ?? null,
    );
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: {
        start: ["Space"],
        cancel: ["Escape"],
        end: ["Space", "Enter"],
      },
    }),
  );

  const keyOf = (id: string | number) => cards.get(String(id))?.key ?? "";
  const columnName = (id: string | number | undefined) => {
    if (id === undefined) return "";
    const s = String(id);
    const status =
      columns.find((c) => columnDropId(c.status.id) === s)?.status ??
      columnOf(s)?.status;
    return status ? statusLabel(status, tStatus) : "";
  };
  const announcements: Announcements = {
    onDragStart: ({ active }) => t("announce.start", { key: keyOf(active.id) }),
    onDragOver: ({ active, over }) =>
      over
        ? t("announce.over", {
            key: keyOf(active.id),
            column: columnName(over.id),
          })
        : undefined,
    onDragEnd: ({ active, over }) =>
      over
        ? t("announce.end", {
            key: keyOf(active.id),
            column: columnName(over.id),
          })
        : t("announce.cancel", { key: keyOf(active.id) }),
    onDragCancel: ({ active }) =>
      t("announce.cancel", { key: keyOf(active.id) }),
  };

  function hrefFor(params: Record<string, string | null>) {
    const next = new URLSearchParams(searchParams.toString());
    for (const [k, v] of Object.entries(params)) {
      if (v === null) next.delete(k);
      else next.set(k, v);
    }
    const qs = next.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  }

  const activeCard = activeId ? cards.get(activeId) : undefined;

  return (
    <DndContext
      id="board-dnd"
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setActiveId(null)}
      accessibility={{
        announcements,
        screenReaderInstructions: { draggable: t("announce.instructions") },
      }}
    >
      <div
        className="flex min-h-0 flex-1 gap-3 overflow-x-auto px-4 pb-4 sm:px-6"
        data-testid="board"
      >
        {columns.map(({ status, cards: list }) => {
          const extra = hidden.get(status.id) ?? 0;
          return (
            <Column
              key={status.id}
              status={status}
              cardIds={list.map((c) => c.id)}
              total={list.length + Math.max(extra, 0)}
              footer={
                status.category === "done" && extra > 0 ? (
                  <Button variant="ghost" size="sm" className="w-full" asChild>
                    <Link
                      href={hrefFor({
                        done: String(doneLimit + DONE_PAGE_SIZE),
                      })}
                      scroll={false}
                      data-testid="show-more-done"
                    >
                      {t("showMore", { count: extra })}
                    </Link>
                  </Button>
                ) : null
              }
            >
              {list.map((card) => (
                <SortableCard
                  key={card.id}
                  card={card}
                  href={hrefFor({ selected: card.key })}
                  statuses={statuses}
                  pending={pending.has(card.id)}
                  onMoveTo={moveToBottom}
                  shouldSuppressClick={() =>
                    Date.now() - lastDragEnd.current < 300
                  }
                />
              ))}
            </Column>
          );
        })}
      </div>
      <DragOverlay>
        {activeCard ? <TicketCard card={activeCard} dragging /> : null}
      </DragOverlay>
    </DndContext>
  );
}
