import { Archive, Eye } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { ActivityFeed } from "@/components/activity/ActivityFeed";
import { AttachmentList } from "@/components/attachments/AttachmentList";
import { CommentList } from "@/components/comments/CommentList";
import { ErrorContextPanel } from "@/components/errors/ErrorContextPanel";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Link } from "@/i18n/navigation";
import type { OrgRole, StatusCategory } from "@/lib/domain/enums";
import { bareName } from "@/lib/domain/principal";
import { cn } from "@/lib/utils";
import { roleAtLeast } from "@/lib/domain/roles";
import { canHaveSubtasks, childProgress } from "@/lib/domain/subtasks";
import type { TicketDetailBundle } from "@/server/queries/ticket-detail";
import { AddSubtaskForm } from "./AddSubtaskForm";
import { PriorityIcon } from "./PriorityIcon";
import {
  DeleteTicketButton,
  TicketDescriptionField,
  TicketFields,
  TicketTitleField,
} from "./TicketFields";
import { WatchButton } from "./WatchButton";
import { TicketTypeIcon } from "./TicketTypeIcon";

const STATUS_TONE: Record<StatusCategory, string> = {
  todo: "bg-cat-todo/15 text-foreground/80 [--dot:var(--cat-todo)]",
  in_progress:
    "bg-cat-progress/15 text-primary dark:text-foreground [--dot:var(--cat-progress)]",
  done: "bg-cat-done/15 text-emerald-700 dark:text-emerald-300 [--dot:var(--cat-done)]",
};

export async function StatusBadge({
  statusKey,
  name,
  category,
}: {
  statusKey: string;
  name: string | null;
  category: StatusCategory;
}) {
  const t = await getTranslations("tickets.status");
  return (
    <Badge
      variant="secondary"
      className={cn("font-medium", STATUS_TONE[category])}
      data-testid="ticket-status"
    >
      <span aria-hidden className="size-1.5 rounded-full bg-(--dot)" />
      {name ?? (t.has(statusKey) ? t(statusKey) : statusKey)}
    </Badge>
  );
}

/**
 * design §10 ticket detail (server component). Used by browse/[ticketKey]
 * (variant "page") and inside the board/list Sheet (variant "sheet").
 */
export async function TicketDetail({
  bundle,
  orgId,
  orgSlug,
  role,
  variant = "page",
}: {
  bundle: TicketDetailBundle;
  orgId: string;
  orgSlug: string;
  role: OrgRole;
  variant?: "page" | "sheet";
}) {
  const { ticket, members, parentOptions, labels } = bundle;
  const t = await getTranslations("tickets");
  const tProjects = await getTranslations("projects");
  const tComments = await getTranslations("comments");
  const tActivity = await getTranslations("activity");
  const tAttachments = await getTranslations("attachments");
  const format = await getFormatter();
  const archived = ticket.project.archivedAt !== null;
  const canEdit = roleAtLeast(role, "member") && !archived;
  const isAdmin = roleAtLeast(role, "admin");
  const target = { orgId, ticketId: ticket.id };
  const progress = childProgress(ticket.children);
  const doneChildren = progress.done;
  const people = members.map((m) => ({
    id: m.id,
    displayName: m.displayName,
    avatarUrl: m.avatarUrl,
  }));
  const reporterName = ticket.reporter
    ? ticket.reporter.kind === "user"
      ? ticket.reporter.displayName
      : `${t(`principal.${ticket.reporter.kind}`)}: ${bareName(ticket.reporter.kind, ticket.reporter.displayName)}`
    : t("principal.system");
  const sheet = variant === "sheet";

  return (
    <article
      className={cn(
        "mx-auto grid w-full gap-6",
        sheet ? "px-4 py-4 sm:px-6" : "max-w-6xl px-4 py-6 sm:px-6",
      )}
      data-testid="ticket-detail"
    >
      <nav className="flex flex-wrap items-center gap-1.5 pr-8 text-sm text-muted-foreground">
        <Link href={`/${orgSlug}/projects`} className="hover:text-foreground">
          {tProjects("title")}
        </Link>
        <span aria-hidden>/</span>
        <Link
          href={`/${orgSlug}/projects/${ticket.project.key}/board`}
          className="hover:text-foreground"
        >
          {ticket.project.name}
        </Link>
        {ticket.parentEpic ? (
          <>
            <span aria-hidden>/</span>
            <Link
              href={`/${orgSlug}/browse/${ticket.parentEpic.key}`}
              className="flex items-center gap-1 hover:text-foreground"
              data-testid="breadcrumb-epic"
            >
              <TicketTypeIcon type="epic" className="size-4" />
              <span className="sr-only">{t("type.epic")}</span>
              {ticket.parentEpic.key}
            </Link>
          </>
        ) : null}
        {ticket.parent ? (
          <>
            <span aria-hidden>/</span>
            <Link
              href={`/${orgSlug}/browse/${ticket.parent.key}`}
              className="flex items-center gap-1 hover:text-foreground"
              data-testid="breadcrumb-parent"
            >
              <TicketTypeIcon type={ticket.parent.type} className="size-4" />
              <span className="sr-only">{t(`type.${ticket.parent.type}`)}</span>
              {ticket.parent.key}
            </Link>
          </>
        ) : null}
        <span aria-hidden>/</span>
        <span className="flex items-center gap-1.5 font-medium text-foreground">
          <TicketTypeIcon type={ticket.type} className="size-4" />
          <span className="sr-only">{t(`type.${ticket.type}`)}</span>
          <span data-testid="ticket-key">{ticket.key}</span>
        </span>
      </nav>

      {archived ? (
        <Alert>
          <Archive className="size-4" />
          <AlertDescription>{t("archivedReadOnly")}</AlertDescription>
        </Alert>
      ) : !roleAtLeast(role, "member") ? (
        <Alert>
          <Eye className="size-4" />
          <AlertDescription>{t("viewerReadOnly")}</AlertDescription>
        </Alert>
      ) : null}

      <div
        className={cn(
          "grid gap-6",
          sheet
            ? "xl:grid-cols-[minmax(0,1fr)_18rem]"
            : "lg:grid-cols-[minmax(0,1fr)_20rem]",
        )}
      >
        <div className="grid min-w-0 content-start gap-6">
          <TicketTitleField
            target={target}
            value={ticket.title}
            canEdit={canEdit}
          />
          <TicketDescriptionField
            target={target}
            value={ticket.description}
            canEdit={canEdit}
          />

          {ticket.type === "epic" ? (
            <section className="grid gap-3" data-testid="epic-children">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">{t("children.title")}</h2>
                {ticket.children.length > 0 ? (
                  <span className="text-xs text-muted-foreground">
                    {t("children.progress", {
                      done: doneChildren,
                      total: ticket.children.length,
                    })}
                  </span>
                ) : null}
              </div>
              {ticket.children.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("children.empty")}
                </p>
              ) : (
                <ul className="divide-y rounded-md border">
                  {ticket.children.map((child) => (
                    <li key={child.id}>
                      <Link
                        href={`/${orgSlug}/browse/${child.key}`}
                        className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-accent"
                      >
                        <TicketTypeIcon type={child.type} />
                        <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">
                          {child.key}
                        </span>
                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate",
                            child.statusCategory === "done" &&
                              "text-muted-foreground line-through",
                          )}
                        >
                          {child.title}
                        </span>
                        <PriorityIcon priority={child.priority} />
                        <StatusBadge
                          statusKey={child.statusKey}
                          name={null}
                          category={child.statusCategory}
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ) : null}

          {canHaveSubtasks(ticket.type) ? (
            <section className="grid gap-3" data-testid="subtasks">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold">{t("subtasks.title")}</h2>
                {progress.total > 0 ? (
                  <span
                    className="text-xs text-muted-foreground"
                    data-testid="subtasks-progress"
                  >
                    {t("subtasks.progress", {
                      done: progress.done,
                      total: progress.total,
                    })}
                  </span>
                ) : null}
              </div>
              {progress.total > 0 ? (
                <div
                  className="h-1.5 overflow-hidden rounded-full bg-muted"
                  aria-hidden
                >
                  <div
                    className="h-full rounded-full bg-emerald-500"
                    style={{
                      width: `${Math.round((progress.done / progress.total) * 100)}%`,
                    }}
                  />
                </div>
              ) : null}
              {ticket.children.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  {t("subtasks.empty")}
                </p>
              ) : (
                <ul className="divide-y rounded-md border">
                  {ticket.children.map((child) => (
                    <li key={child.id}>
                      <Link
                        href={`/${orgSlug}/browse/${child.key}`}
                        className="flex items-center gap-3 px-3 py-2 text-sm hover:bg-accent"
                        data-testid={`subtask-${child.key}`}
                      >
                        <TicketTypeIcon type={child.type} />
                        <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">
                          {child.key}
                        </span>
                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate",
                            child.statusCategory === "done" &&
                              "text-muted-foreground line-through",
                          )}
                        >
                          {child.title}
                        </span>
                        <span className="hidden max-w-32 truncate text-xs text-muted-foreground sm:inline">
                          {child.assigneeName ?? t("unassigned")}
                        </span>
                        <StatusBadge
                          statusKey={child.statusKey}
                          name={null}
                          category={child.statusCategory}
                        />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
              {canEdit ? (
                <AddSubtaskForm
                  orgId={orgId}
                  projectId={ticket.project.id}
                  parentId={ticket.id}
                  people={people}
                />
              ) : null}
            </section>
          ) : null}

          {bundle.errors.groups.length > 0 ? (
            <ErrorContextPanel
              orgId={orgId}
              groups={bundle.errors.groups}
              initialEvent={bundle.errors.initialEvent}
            />
          ) : null}

          <section className="grid gap-3">
            <h2 className="text-sm font-semibold">
              {tAttachments("title")}
              {bundle.attachments.length > 0 ? (
                <span className="ml-1.5 font-normal text-muted-foreground">
                  {bundle.attachments.length}
                </span>
              ) : null}
            </h2>
            <AttachmentList
              attachments={bundle.attachments}
              orgId={orgId}
              ticketId={ticket.id}
              currentUserId={bundle.currentUserId}
              canWrite={canEdit}
              isAdmin={isAdmin}
            />
          </section>

          <Tabs defaultValue="comments" className="gap-4">
            <TabsList>
              <TabsTrigger value="comments" data-testid="tab-comments">
                {tComments("title")}
                <span className="text-muted-foreground">
                  {bundle.comments.length}
                </span>
              </TabsTrigger>
              <TabsTrigger value="history" data-testid="tab-history">
                {tActivity("title")}
              </TabsTrigger>
            </TabsList>
            <TabsContent value="comments">
              <CommentList
                comments={bundle.comments}
                orgId={orgId}
                ticketId={ticket.id}
                currentUserId={bundle.currentUserId}
                canWrite={canEdit}
                isAdmin={isAdmin}
              />
            </TabsContent>
            <TabsContent value="history">
              <ActivityFeed entries={bundle.activity} />
            </TabsContent>
          </Tabs>
        </div>

        <aside className="grid content-start gap-4">
          <WatchButton
            orgId={orgId}
            ticketId={ticket.id}
            watching={bundle.watchers.watching}
            count={bundle.watchers.count}
          />
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-2">
              <CardTitle className="text-sm">{t("details")}</CardTitle>
              <StatusBadge
                statusKey={ticket.status.key}
                name={ticket.status.name}
                category={ticket.status.category}
              />
            </CardHeader>
            <CardContent className="grid gap-4">
              <TicketFields
                target={target}
                projectId={ticket.project.id}
                canEdit={canEdit}
                ticketKey={ticket.key}
                type={ticket.type}
                hasChildren={ticket.children.length > 0}
                statusKey={ticket.status.key}
                statuses={bundle.statuses}
                priority={ticket.priority}
                assigneeId={ticket.assigneeId}
                parentId={ticket.parentId}
                dueDate={ticket.dueDate}
                labels={ticket.labels.map((l) => l.name)}
                people={people}
                parentOptions={parentOptions}
                availableLabels={labels}
              />
              <Separator />
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
                <dt className="text-muted-foreground">
                  {t("fields.reporter")}
                </dt>
                <dd className="truncate" data-testid="ticket-reporter">
                  {reporterName}
                </dd>
                <dt className="text-muted-foreground">{t("fields.source")}</dt>
                <dd data-testid="ticket-source">
                  {t(`source.${ticket.source}`)}
                </dd>
                <dt className="text-muted-foreground">{t("fields.created")}</dt>
                <dd>
                  <time dateTime={ticket.createdAt}>
                    {format.dateTime(new Date(ticket.createdAt), {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </time>
                </dd>
                <dt className="text-muted-foreground">{t("fields.updated")}</dt>
                <dd>
                  <time dateTime={ticket.updatedAt}>
                    {format.dateTime(new Date(ticket.updatedAt), {
                      dateStyle: "medium",
                      timeStyle: "short",
                    })}
                  </time>
                </dd>
              </dl>
            </CardContent>
          </Card>
          {roleAtLeast(role, "admin") ? (
            <div className="flex justify-end">
              <DeleteTicketButton
                target={target}
                ticketKey={ticket.key}
                type={ticket.type}
                redirectTo={`/${orgSlug}/projects/${ticket.project.key}/board`}
              />
            </div>
          ) : null}
        </aside>
      </div>
    </article>
  );
}
