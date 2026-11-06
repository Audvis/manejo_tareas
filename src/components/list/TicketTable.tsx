import { Siren } from "lucide-react";
import { getFormatter, getNow, getTranslations } from "next-intl/server";
import { EmptyState } from "@/components/states/EmptyState";
import { UserAvatar } from "@/components/shell/UserAvatar";
import { PriorityIcon } from "@/components/tickets/PriorityIcon";
import { StatusBadge } from "@/components/tickets/TicketDetail";
import { TicketTypeIcon } from "@/components/tickets/TicketTypeIcon";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Link } from "@/i18n/navigation";
import type { TicketCardData } from "@/lib/board/cards";
import { cn } from "@/lib/utils";

/** design §10 List rows (server-rendered); a row opens the detail Sheet. */
export async function TicketTable({
  rows,
  hrefFor,
  statusNames,
}: {
  rows: TicketCardData[];
  /** Link that opens the row's ticket (`?selected=KEY` with current filters). */
  hrefFor: (key: string) => string;
  statusNames: Record<string, string | null>;
}) {
  const t = await getTranslations("list");
  const tTickets = await getTranslations("tickets");
  const format = await getFormatter();
  const now = await getNow();

  if (rows.length === 0) {
    return <EmptyState title={t("empty")} description={t("emptyHint")} />;
  }

  return (
    <div className="overflow-hidden rounded-lg border">
      <Table data-testid="ticket-table">
        <TableHeader>
          <TableRow className="bg-muted/40 hover:bg-muted/40">
            <TableHead className="w-28">{t("columns.key")}</TableHead>
            <TableHead>{t("columns.title")}</TableHead>
            <TableHead className="w-36">{t("columns.status")}</TableHead>
            <TableHead className="hidden w-32 md:table-cell">
              {t("columns.priority")}
            </TableHead>
            <TableHead className="hidden w-44 lg:table-cell">
              {t("columns.assignee")}
            </TableHead>
            <TableHead className="hidden w-32 text-right sm:table-cell">
              {t("columns.updated")}
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => (
            <TableRow
              key={row.id}
              className="group relative"
              data-testid={`row-${row.key}`}
            >
              <TableCell className="font-mono text-xs text-muted-foreground">
                <span className="flex items-center gap-2">
                  <TicketTypeIcon type={row.type} />
                  <span className="sr-only">
                    {tTickets(`type.${row.type}`)}
                  </span>
                  {row.key}
                </span>
              </TableCell>
              <TableCell className="max-w-0">
                <div className="flex min-w-0 items-center gap-2">
                  <Link
                    href={hrefFor(row.key)}
                    scroll={false}
                    className={cn(
                      "truncate font-medium after:absolute after:inset-0 after:content-[''] hover:underline",
                      row.statusCategory === "done" &&
                        "text-muted-foreground line-through",
                    )}
                  >
                    {row.title}
                  </Link>
                  {row.errorCount ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-red-500/10 px-1.5 py-0.5 text-xs text-red-700 dark:text-red-300">
                      <Siren aria-hidden className="size-3" />
                      {format.number(row.errorCount, { notation: "compact" })}
                    </span>
                  ) : null}
                  {row.labels.slice(0, 3).map((label) => (
                    <span
                      key={label.id}
                      className="hidden shrink-0 rounded-sm bg-muted px-1.5 py-0.5 text-xs text-muted-foreground xl:inline"
                    >
                      {label.name}
                    </span>
                  ))}
                </div>
              </TableCell>
              <TableCell>
                <StatusBadge
                  statusKey={row.statusKey}
                  name={statusNames[row.statusId] ?? null}
                  category={row.statusCategory}
                />
              </TableCell>
              <TableCell className="hidden md:table-cell">
                <span className="flex items-center gap-1.5 text-sm">
                  <PriorityIcon priority={row.priority} />
                  {tTickets(`priority.${row.priority}`)}
                </span>
              </TableCell>
              <TableCell className="hidden lg:table-cell">
                {row.assigneeName ? (
                  <span className="flex min-w-0 items-center gap-2 text-sm">
                    <UserAvatar
                      name={row.assigneeName}
                      url={row.assigneeAvatarUrl}
                      className="size-6"
                    />
                    <span className="truncate">{row.assigneeName}</span>
                  </span>
                ) : (
                  <span className="text-sm text-muted-foreground">
                    {tTickets("unassigned")}
                  </span>
                )}
              </TableCell>
              <TableCell className="hidden text-right text-xs text-muted-foreground sm:table-cell">
                <time
                  dateTime={row.updatedAt}
                  title={format.dateTime(new Date(row.updatedAt), {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                >
                  {format.relativeTime(new Date(row.updatedAt), now)}
                </time>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
