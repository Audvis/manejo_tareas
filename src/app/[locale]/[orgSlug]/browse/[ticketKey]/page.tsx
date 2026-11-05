import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TicketDetail } from "@/components/tickets/TicketDetail";
import { parseTicketKey } from "@/lib/domain/ticket-key";
import { getOrgContext } from "@/server/queries/org";
import { listMembers } from "@/server/queries/projects";
import {
  getTicketByKey,
  listEpics,
  listLabels,
} from "@/server/queries/tickets";

type Params = Promise<{ orgSlug: string; ticketKey: string }>;

async function load(params: Params) {
  const { orgSlug, ticketKey } = await params;
  const key = parseTicketKey(ticketKey);
  if (!key) return null;
  const ctx = await getOrgContext(orgSlug);
  if (!ctx) return null;
  const ticket = await getTicketByKey(ctx.org.id, key);
  if (!ticket) return null;
  return { ctx, ticket };
}

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const data = await load(params);
  return data ? { title: `${data.ticket.key} ${data.ticket.title}` } : {};
}

export default async function BrowseTicketPage({ params }: { params: Params }) {
  const data = await load(params);
  if (!data) notFound();
  const { ctx, ticket } = data;
  const [members, epics, labels] = await Promise.all([
    listMembers(ctx.org.id),
    listEpics(ticket.project.id, ticket.id),
    listLabels(ctx.org.id),
  ]);

  return (
    <TicketDetail
      ticket={ticket}
      orgId={ctx.org.id}
      orgSlug={ctx.org.slug}
      role={ctx.role}
      members={members}
      epics={epics}
      labels={labels}
    />
  );
}
