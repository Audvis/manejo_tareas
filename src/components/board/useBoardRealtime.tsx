"use client";

import { useEffect, useRef } from "react";
import { fetchCard, type TicketCardData } from "@/lib/board/cards";
import { createClient } from "@/lib/supabase/client";

const DEBOUNCE_MS = 150;

export type BoardRealtimeHandlers = {
  /** Card ids currently on the board (DELETE events for other ids are ignored). */
  has: (id: string) => boolean;
  /** True while an optimistic move of this card awaits the server. */
  isPending: (id: string) => boolean;
  upsert: (card: TicketCardData) => void;
  remove: (id: string) => void;
  /** Full refetch after CHANNEL_ERROR or a reconnect. */
  resync: () => void;
};

/**
 * design §10 Realtime (VIEW-3, PERF-4): INSERT/UPDATE filtered by project,
 * an unfiltered DELETE listener (Postgres Changes cannot filter deletes),
 * and a 150 ms per-id debounced refetch from ticket_cards.
 */
export function useBoardRealtime(
  projectId: string,
  handlers: BoardRealtimeHandlers,
) {
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });

  useEffect(() => {
    const supabase = createClient();
    const timers = new Map<string, ReturnType<typeof setTimeout>>();
    let disposed = false;
    let hadError = false;

    async function refetch(id: string) {
      timers.delete(id);
      if (disposed || ref.current.isPending(id)) return;
      try {
        const card = await fetchCard(supabase, id);
        if (disposed || ref.current.isPending(id)) return;
        if (!card || card.projectId !== projectId) ref.current.remove(id);
        else ref.current.upsert(card);
      } catch {
        // A failed refetch is repaired by the next event or resync.
      }
    }

    function schedule(id: unknown) {
      if (typeof id !== "string" || ref.current.isPending(id)) return;
      const existing = timers.get(id);
      if (existing) clearTimeout(existing);
      timers.set(
        id,
        setTimeout(() => void refetch(id), DEBOUNCE_MS),
      );
    }

    const filter = `project_id=eq.${projectId}`;
    const channel = supabase
      .channel(`board:${projectId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "tickets", filter },
        (payload) => schedule(payload.new.id),
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "tickets", filter },
        (payload) => schedule(payload.new.id),
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "tickets" },
        (payload) => {
          const id = payload.old.id;
          if (typeof id === "string" && ref.current.has(id)) {
            ref.current.remove(id);
          }
        },
      );

    // The browser client reads the session from cookies lazily; hand the
    // user's JWT to Realtime before joining, or RLS sees an anonymous
    // subscriber and filters out every event.
    void supabase.auth.getSession().then(async ({ data }) => {
      if (disposed) return;
      if (data.session)
        await supabase.realtime.setAuth(data.session.access_token);
      if (disposed) return;
      channel.subscribe((status) => {
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          hadError = true;
          ref.current.resync();
        } else if (status === "SUBSCRIBED" && hadError) {
          hadError = false;
          ref.current.resync();
        }
      });
    });

    return () => {
      disposed = true;
      for (const timer of timers.values()) clearTimeout(timer);
      void supabase.removeChannel(channel);
    };
  }, [projectId]);
}
