import { Suspense } from "react";
import { TicketDetail } from "@/components/tickets/TicketDetail";
import { TicketSheet } from "@/components/tickets/TicketSheet";
import { getTranslations } from "next-intl/server";
import { getUser } from "@/server/auth/session";
import { createClient } from "@/lib/supabase/server";
import { listTickets, parseListParams } from "@/server/queries/list";
import type { OrgContext } from "@/server/queries/org";
import { listMembers } from "@/server/queries/projects";
import { loadTicketDetail } from "@/server/queries/ticket-detail";
import { listLabels } from "@/server/queries/tickets";
import { FiltersBar, type FacetOption } from "./FiltersBar";
import { Pagination } from "./Pagination";
import { TicketTable } from "./TicketTable";

type RawParams = Record<string, string | string[] | undefined>;

function toQuery(raw: RawParams, patch: Record<string, string | null>) {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === "string") params.set(k, v);
    else if (Array.isArray(v)) params.set(k, v.join(","));
  }
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) params.delete(k);
    else params.set(k, v);
  }
  return params.toString();
}

/**
 * design §10 List: shared by projects/[projectKey]/list and issues. The URL is
 * the whole state, so a copied link reproduces the view (AC 18).
 */
export async function ListView({
  ctx,
  project,
  basePath,
  searchParams,
}: {
  ctx: OrgContext;
  project?: { id: string };
  /** Locale-less path of the page, e.g. `/demo/issues`. */
  basePath: string;
  searchParams: RawParams;
}) {
  const filters = parseListParams(searchParams);
  const user = await getUser();
  const supabase = await createClient();
  let statusQuery = supabase
    .from("project_statuses")
    .select("id, key, name, position")
    .eq("organization_id", ctx.org.id)
    .order("position");
  if (project) statusQuery = statusQuery.eq("project_id", project.id);

  const selectedKey =
    typeof searchParams.selected === "string" ? searchParams.selected : null;
  const [tStatus, result, statuses, members, labels, selected] =
    await Promise.all([
      getTranslations("tickets.status"),
      listTickets({
        orgId: ctx.org.id,
        projectId: project?.id,
        userId: user?.id ?? "",
        filters,
      }),
      statusQuery,
      listMembers(ctx.org.id),
      listLabels(ctx.org.id),
      selectedKey ? loadTicketDetail(ctx, selectedKey) : Promise.resolve(null),
    ]);

  const statusRows = statuses.data ?? [];
  const statusOptions: FacetOption[] = [];
  const seen = new Set<string>();
  for (const s of statusRows) {
    if (seen.has(s.key)) continue;
    seen.add(s.key);
    statusOptions.push({
      value: s.key,
      label: s.name ?? (tStatus.has(s.key) ? tStatus(s.key) : s.key),
    });
  }
  const statusNames = Object.fromEntries(statusRows.map((s) => [s.id, s.name]));

  const href = (patch: Record<string, string | null>) => {
    const qs = toQuery(searchParams, patch);
    return qs ? `${basePath}?${qs}` : basePath;
  };

  return (
    <div className="grid gap-4 px-4 pb-6 sm:px-6">
      <Suspense>
        <FiltersBar
          statuses={statusOptions}
          people={members.map((m) => ({ value: m.id, label: m.displayName }))}
          labels={labels.map((l) => ({ value: l.name, label: l.name }))}
        />
      </Suspense>
      <TicketTable
        rows={result.rows}
        hrefFor={(key) => href({ selected: key })}
        statusNames={statusNames}
      />
      <Pagination
        page={result.page}
        pageSize={result.pageSize}
        total={result.total}
        hrefForPage={(page) =>
          href({ page: page === 1 ? null : String(page), selected: null })
        }
      />
      {selected ? (
        <TicketSheet ticketKey={selected.ticket.key} orgSlug={ctx.org.slug}>
          <TicketDetail
            bundle={selected}
            orgId={ctx.org.id}
            orgSlug={ctx.org.slug}
            role={ctx.role}
            variant="sheet"
          />
        </TicketSheet>
      ) : null}
    </div>
  );
}
