import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Board } from "@/components/board/Board";
import { ProjectHeader } from "@/components/projects/ProjectHeader";
import { CreateTicketDialog } from "@/components/tickets/CreateTicketDialog";
import { ShowSubtasksToggle } from "@/components/tickets/ShowSubtasksToggle";
import { TicketDetail } from "@/components/tickets/TicketDetail";
import { TicketSheet } from "@/components/tickets/TicketSheet";
import { DONE_PAGE_SIZE } from "@/lib/board/cards";
import { parseProjectKey } from "@/lib/domain/project-key";
import { roleAtLeast } from "@/lib/domain/roles";
import { showSubtasks } from "@/lib/domain/subtasks";
import { getBoard } from "@/server/queries/board";
import { getOrgContext } from "@/server/queries/org";
import { getProjectByKey, listMembers } from "@/server/queries/projects";
import { loadTicketDetail } from "@/server/queries/ticket-detail";
import { listParentOptions, listLabels } from "@/server/queries/tickets";

type Params = Promise<{ orgSlug: string; projectKey: string }>;
type Search = Promise<{ selected?: string; done?: string; subtasks?: string }>;

const MAX_DONE = 2000;

function parseDoneLimit(value: string | undefined): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < DONE_PAGE_SIZE) return DONE_PAGE_SIZE;
  return Math.min(n, MAX_DONE);
}

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const { projectKey } = await params;
  const t = await getTranslations("board");
  return {
    title: `${parseProjectKey(projectKey) ?? projectKey} · ${t("title")}`,
  };
}

/** design §10 board (VIEW-1…3, AC 15–17). */
export default async function BoardPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: Search;
}) {
  const [{ orgSlug, projectKey }, search] = await Promise.all([
    params,
    searchParams,
  ]);
  const key = parseProjectKey(projectKey);
  if (!key) notFound();
  const ctx = await getOrgContext(orgSlug);
  if (!ctx) notFound();
  const project = await getProjectByKey(ctx.org.id, key);
  if (!project) notFound();

  const doneLimit = parseDoneLimit(search.done);
  const includeSubtasks = showSubtasks({ subtasks: search.subtasks });
  const canWrite =
    roleAtLeast(ctx.role, "member") && project.archived_at === null;
  const [columns, selected, members, labels, parents] = await Promise.all([
    getBoard(project.id, doneLimit, includeSubtasks),
    search.selected
      ? loadTicketDetail(ctx, search.selected)
      : Promise.resolve(null),
    canWrite ? listMembers(ctx.org.id) : Promise.resolve([]),
    canWrite ? listLabels(ctx.org.id) : Promise.resolve([]),
    canWrite ? listParentOptions(project.id) : Promise.resolve([]),
  ]);

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col gap-4">
      <ProjectHeader
        orgSlug={ctx.org.slug}
        project={{
          key: project.key,
          name: project.name,
          archivedAt: project.archived_at,
        }}
        active="board"
        actions={
          <>
            <Suspense>
              <ShowSubtasksToggle />
            </Suspense>
            {canWrite ? (
              <CreateTicketDialog
                orgId={ctx.org.id}
                orgSlug={ctx.org.slug}
                projects={[
                  { id: project.id, key: project.key, name: project.name },
                ]}
                defaultProjectId={project.id}
                people={members.map((m) => ({
                  id: m.id,
                  displayName: m.displayName,
                  avatarUrl: m.avatarUrl,
                }))}
                labels={labels}
                parentsByProject={{ [project.id]: parents }}
                openCreated={false}
              />
            ) : null}
          </>
        }
      />
      <Board
        orgId={ctx.org.id}
        projectId={project.id}
        columns={columns}
        doneLimit={doneLimit}
        includeSubtasks={includeSubtasks}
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
