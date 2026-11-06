import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TicketDetail } from "@/components/tickets/TicketDetail";
import { parseTicketKey } from "@/lib/domain/ticket-key";
import { getOrgContext } from "@/server/queries/org";
import { loadTicketDetail } from "@/server/queries/ticket-detail";
import { getTicketByKey } from "@/server/queries/tickets";

type Params = Promise<{ orgSlug: string; ticketKey: string }>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { orgSlug, ticketKey } = await params;
  const key = parseTicketKey(ticketKey);
  const ctx = key ? await getOrgContext(orgSlug) : null;
  const ticket = ctx && key ? await getTicketByKey(ctx.org.id, key) : null;
  return ticket ? { title: `${ticket.key} ${ticket.title}` } : {};
}

/** Full-page ticket detail (VIEW-6); board and list use the Sheet variant. */
export default async function BrowseTicketPage({ params }: { params: Params }) {
  const { orgSlug, ticketKey } = await params;
  const ctx = await getOrgContext(orgSlug);
  if (!ctx) notFound();
  const bundle = await loadTicketDetail(ctx, ticketKey);
  if (!bundle) notFound();

  return (
    <TicketDetail
      bundle={bundle}
      orgId={ctx.org.id}
      orgSlug={ctx.org.slug}
      role={ctx.role}
    />
  );
}
