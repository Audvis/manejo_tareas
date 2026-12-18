"use client";

import {
  Cloud,
  ExternalLink,
  Siren,
  Webhook,
  type LucideIcon,
} from "lucide-react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { useErrorMessage } from "@/components/forms/use-action-runner";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ErrorLevel, TicketSource } from "@/lib/domain/enums";
import {
  enrichmentErrorCode,
  type ErrorEventView,
  type ErrorGroupView,
} from "@/lib/errors/event-view";
import { cn } from "@/lib/utils";
import { getErrorEvent } from "@/server/actions/tickets";
import { Breadcrumbs } from "./Breadcrumbs";
import { RawPayload } from "./RawPayload";
import { RequestInfo } from "./RequestInfo";
import { StackTrace } from "./StackTrace";

const LEVEL_TONE: Record<ErrorLevel, string> = {
  debug: "bg-muted text-muted-foreground",
  info: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  warning: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  error: "bg-red-500/15 text-red-700 dark:text-red-300",
  fatal: "bg-red-700 text-white",
};

const SOURCE_ICON: Partial<Record<TicketSource, LucideIcon>> = {
  sentry: Siren,
  cloudwatch_alarm: Cloud,
  cloudwatch_logs: Cloud,
  webhook: Webhook,
};

function Section({
  title,
  children,
  testId,
}: {
  title: string;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <section className="grid gap-2" data-testid={testId}>
      <h3 className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
        {title}
      </h3>
      {children}
    </section>
  );
}

function KeyValues({ entries }: { entries: [string, unknown][] }) {
  return (
    <dl className="grid grid-cols-[minmax(6rem,auto)_1fr] gap-x-4 gap-y-1 text-xs">
      {entries.map(([key, value]) => (
        <div key={key} className="contents">
          <dt className="font-mono text-muted-foreground">{key}</dt>
          <dd className="min-w-0 font-mono break-all">
            {typeof value === "string" ||
            typeof value === "number" ||
            typeof value === "boolean" ? (
              String(value)
            ) : (
              <pre className="overflow-x-auto whitespace-pre-wrap">
                {JSON.stringify(value, null, 2)}
              </pre>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** VIEW-7: everything captured about the error linked to this ticket. */
export function ErrorContextPanel({
  orgId,
  groups,
  initialEvent,
}: {
  orgId: string;
  groups: ErrorGroupView[];
  initialEvent: ErrorEventView | null;
}) {
  const t = useTranslations("errorsPanel");
  const tSource = useTranslations("tickets.source");
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const errorMessage = useErrorMessage();
  const [groupId, setGroupId] = useState(groups[0]?.id ?? "");
  const [event, setEvent] = useState(initialEvent);
  const [pending, startTransition] = useTransition();
  const group = groups.find((g) => g.id === groupId) ?? groups[0];
  if (!group) return null;

  function loadEvent(eventId: string) {
    startTransition(async () => {
      const result = await getErrorEvent({ orgId, eventId });
      if (result.ok) setEvent(result.data);
      else toast.error(errorMessage(result.error));
    });
  }

  function selectGroup(id: string) {
    setGroupId(id);
    const next = groups.find((g) => g.id === id);
    const eventId = next?.lastEventId ?? next?.events[0]?.id;
    if (eventId) loadEvent(eventId);
    else setEvent(null);
  }

  const SourceIcon = SOURCE_ICON[group.source] ?? Siren;
  const enrichError = enrichmentErrorCode(event?.enrichmentError ?? null);
  const enrichKey = enrichError ? `enrichment.${enrichError.code}` : null;

  return (
    <section
      className="grid gap-4 rounded-xl border border-red-500/30 bg-red-500/[0.03] p-4"
      aria-label={t("title")}
      data-testid="error-context"
    >
      <header className="grid gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <SourceIcon aria-hidden className="size-4 text-red-500" />
            {t("title")}
          </h2>
          {groups.length > 1 ? (
            <Select value={group.id} onValueChange={selectGroup}>
              <SelectTrigger
                size="sm"
                className="ml-auto max-w-64"
                aria-label={t("groupSelect")}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {groups.map((g) => (
                  <SelectItem key={g.id} value={g.id}>
                    <span className="truncate">{g.title}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>
        <div className="grid gap-2">
          <p className="font-mono text-sm font-medium break-words">
            {group.title}
          </p>
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <Badge
              className={cn("font-medium", LEVEL_TONE[group.level])}
              data-testid="error-level"
            >
              {t(`level.${group.level}`)}
            </Badge>
            <Badge variant="outline" data-testid="error-source">
              {tSource(group.source)}
              {group.integration ? ` · ${group.integration.name}` : ""}
            </Badge>
            {group.environment ? (
              <Badge variant="secondary">
                {t("environment", { value: group.environment })}
              </Badge>
            ) : null}
            {group.release ? (
              <Badge variant="secondary">
                {t("release", { value: group.release })}
              </Badge>
            ) : null}
            {group.service ? (
              <Badge variant="secondary">
                {t("service", { value: group.service })}
              </Badge>
            ) : null}
            {group.sourceUrl ? (
              <a
                href={group.sourceUrl}
                target="_blank"
                rel="noopener noreferrer nofollow"
                className="ml-auto inline-flex items-center gap-1 text-primary hover:underline"
              >
                {t("openSource", { source: tSource(group.source) })}
                <ExternalLink aria-hidden className="size-3" />
              </a>
            ) : null}
          </div>
          <dl className="grid grid-cols-3 gap-2 text-xs">
            <div className="rounded-md bg-white/50 p-2 dark:bg-black/20">
              <dt className="text-muted-foreground">{t("occurrences")}</dt>
              <dd
                className="text-base font-semibold tabular-nums"
                data-testid="error-count"
              >
                {format.number(group.occurrenceCount)}
              </dd>
            </div>
            <div className="rounded-md bg-white/50 p-2 dark:bg-black/20">
              <dt className="text-muted-foreground">{t("firstSeen")}</dt>
              <dd
                title={format.dateTime(new Date(group.firstSeen), {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
                suppressHydrationWarning
              >
                {format.relativeTime(new Date(group.firstSeen), now)}
              </dd>
            </div>
            <div className="rounded-md bg-white/50 p-2 dark:bg-black/20">
              <dt className="text-muted-foreground">{t("lastSeen")}</dt>
              <dd
                title={format.dateTime(new Date(group.lastSeen), {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
                suppressHydrationWarning
              >
                {format.relativeTime(new Date(group.lastSeen), now)}
              </dd>
            </div>
          </dl>
        </div>
      </header>

      {group.events.length > 1 ? (
        <Select value={event?.id ?? ""} onValueChange={loadEvent}>
          <SelectTrigger
            size="sm"
            className="w-full sm:w-80"
            aria-label={t("eventSelect")}
          >
            <SelectValue placeholder={t("eventSelect")} />
          </SelectTrigger>
          <SelectContent>
            {group.events.map((e, i) => (
              <SelectItem key={e.id} value={e.id}>
                {t("eventOption", {
                  n: group.events.length - i,
                  date: format.dateTime(new Date(e.occurredAt ?? e.createdAt), {
                    dateStyle: "medium",
                    timeStyle: "medium",
                  }),
                })}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}

      {!event ? (
        <p className="text-sm text-muted-foreground">{t("noEvent")}</p>
      ) : (
        <div
          className={cn("grid gap-5", pending && "opacity-60")}
          data-testid="error-event"
        >
          <div className="grid gap-1">
            {event.errorType ? (
              <p className="font-mono text-xs font-semibold text-red-600 dark:text-red-400">
                {event.errorType}
              </p>
            ) : null}
            {event.message ? (
              <p
                className="font-mono text-sm break-words"
                data-testid="error-message"
              >
                {event.message}
              </p>
            ) : null}
            <p className="text-xs text-muted-foreground">
              {[
                event.occurredAt
                  ? format.dateTime(new Date(event.occurredAt), {
                      dateStyle: "medium",
                      timeStyle: "medium",
                    })
                  : null,
                event.platform
                  ? t("platform", { value: event.platform })
                  : null,
                event.serverName
                  ? t("server", { value: event.serverName })
                  : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {event.enrichmentStatus !== "not_needed" ? (
              <p className="text-xs" data-testid="enrichment-status">
                {t(`enrichmentStatus.${event.enrichmentStatus}`)}
                {enrichKey && t.has(enrichKey)
                  ? ` · ${t(enrichKey, { status: enrichError?.status ?? "" })}`
                  : null}
              </p>
            ) : null}
          </div>

          {event.stackFrames.length > 0 || event.stackRaw ? (
            <Section title={t("sections.stack")}>
              <StackTrace
                key={event.id}
                frames={event.stackFrames}
                raw={event.stackRaw}
              />
            </Section>
          ) : null}

          {event.breadcrumbs.length > 0 ? (
            <Section title={t("sections.breadcrumbs")}>
              <Breadcrumbs items={event.breadcrumbs} />
            </Section>
          ) : null}

          {event.tags.length > 0 ? (
            <Section title={t("sections.tags")} testId="error-tags">
              <ul className="flex flex-wrap gap-1.5">
                {event.tags.map(([k, v]) => (
                  <li
                    key={k}
                    className="inline-flex overflow-hidden rounded-md border text-xs"
                  >
                    <span className="bg-muted px-1.5 py-0.5 text-muted-foreground">
                      {k}
                    </span>
                    <span className="px-1.5 py-0.5 font-mono">{v}</span>
                  </li>
                ))}
              </ul>
            </Section>
          ) : null}

          {event.request ? (
            <Section title={t("sections.request")}>
              <RequestInfo request={event.request} />
            </Section>
          ) : null}

          {event.user.length > 0 ? (
            <Section title={t("sections.user")} testId="error-user">
              <KeyValues entries={event.user} />
            </Section>
          ) : null}

          {event.contexts.length > 0 ? (
            <Section title={t("sections.contexts")} testId="error-contexts">
              <KeyValues entries={event.contexts} />
            </Section>
          ) : null}

          {event.extra.length > 0 ? (
            <Section title={t("sections.extra")}>
              <KeyValues entries={event.extra} />
            </Section>
          ) : null}

          <Section title={t("sections.raw")}>
            <RawPayload orgId={orgId} eventId={event.id} />
          </Section>
        </div>
      )}
    </section>
  );
}
