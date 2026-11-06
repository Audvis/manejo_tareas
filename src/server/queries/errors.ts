import "server-only";
import {
  EVENT_COLUMNS,
  toEventView,
  type ErrorEventView,
  type ErrorGroupView,
} from "@/lib/errors/event-view";
import { createClient } from "@/lib/supabase/server";
import { toAppError } from "@/server/db/errors";
import type { Db } from "@/server/services/types";

const EVENTS_PER_GROUP = 20;

export type TicketErrors = {
  groups: ErrorGroupView[];
  /** The latest event of the first group, rendered on first paint. */
  initialEvent: ErrorEventView | null;
};

export async function loadErrorEvent(
  db: Db,
  orgId: string,
  eventId: string,
): Promise<ErrorEventView | null> {
  const { data, error } = await db
    .from("error_events")
    .select(EVENT_COLUMNS)
    .eq("organization_id", orgId)
    .eq("id", eventId)
    .maybeSingle();
  if (error) throw toAppError(error);
  return data ? toEventView(data) : null;
}

/** design §10 VIEW-7: error groups linked to the ticket, most recent first. */
export async function getTicketErrors(
  orgId: string,
  ticketId: string,
): Promise<TicketErrors> {
  const supabase = await createClient();
  const { data: groups } = await supabase
    .from("error_groups")
    .select(
      "id, integration_id, source, title, level, environment, release, service, first_seen, last_seen, occurrence_count, source_url, external_id, last_event_id",
    )
    .eq("organization_id", orgId)
    .eq("ticket_id", ticketId)
    .order("last_seen", { ascending: false });
  if (!groups || groups.length === 0) return { groups: [], initialEvent: null };

  const integrationIds = [...new Set(groups.map((g) => g.integration_id))];
  const [integrations, ...events] = await Promise.all([
    supabase
      .from("integrations")
      .select("id, name, type")
      .in("id", integrationIds),
    ...groups.map((g) =>
      supabase
        .from("error_events")
        .select("id, occurred_at, created_at, occurrences")
        .eq("group_id", g.id)
        .order("created_at", { ascending: false })
        .limit(EVENTS_PER_GROUP),
    ),
  ]);
  const integrationById = new Map(
    (integrations.data ?? []).map((i) => [i.id, i]),
  );

  const views: ErrorGroupView[] = groups.map((g, i) => {
    const integration = integrationById.get(g.integration_id);
    return {
      id: g.id,
      source: g.source,
      title: g.title,
      level: g.level,
      environment: g.environment,
      release: g.release,
      service: g.service,
      firstSeen: g.first_seen,
      lastSeen: g.last_seen,
      occurrenceCount: g.occurrence_count,
      sourceUrl: g.source_url,
      externalId: g.external_id,
      lastEventId: g.last_event_id,
      integration: integration
        ? { name: integration.name, type: integration.type }
        : null,
      events: (events[i]?.data ?? []).map((e) => ({
        id: e.id,
        occurredAt: e.occurred_at,
        createdAt: e.created_at,
        occurrences: e.occurrences,
      })),
    };
  });

  const first = views[0]!;
  const firstEventId = first.lastEventId ?? first.events[0]?.id ?? null;
  const initialEvent = firstEventId
    ? await loadErrorEvent(supabase, orgId, firstEventId)
    : null;
  return { groups: views, initialEvent };
}
