"use client";

import {
  Bot,
  History,
  MessageSquare,
  Paperclip,
  PencilLine,
  PlusCircle,
  Siren,
  Tag,
  Trash2,
  Webhook,
  type LucideIcon,
} from "lucide-react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import type { ActivityKind } from "@/lib/domain/enums";
import type { ActivityEntry } from "@/server/queries/collaboration";
import { activityMessage } from "./activity-message";

const ICONS: Record<ActivityKind, LucideIcon> = {
  ticket_created: PlusCircle,
  field_changed: PencilLine,
  label_added: Tag,
  label_removed: Tag,
  comment_added: MessageSquare,
  comment_edited: MessageSquare,
  comment_deleted: Trash2,
  attachment_added: Paperclip,
  attachment_removed: Paperclip,
  ticket_deleted: Trash2,
  error_linked: Siren,
  error_regressed: Siren,
  external_signal: Webhook,
};

/** COL-4/5: translated activity sentences with relative, zone-aware times. */
export function ActivityFeed({ entries }: { entries: ActivityEntry[] }) {
  const t = useTranslations();
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const formatDate = (iso: string) =>
    // Calendar dates (due_date) have no zone: format them as UTC midnight.
    format.dateTime(new Date(`${iso}T00:00:00Z`), {
      dateStyle: "medium",
      timeZone: "UTC",
    });

  if (entries.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">{t("activity.empty")}</p>
    );
  }

  return (
    <ol className="grid gap-3" data-testid="activity-feed">
      {entries.map((entry) => {
        const Icon =
          entry.actor.kind === "api_token"
            ? Bot
            : (ICONS[entry.kind] ?? History);
        const date = new Date(entry.createdAt);
        return (
          <li
            key={entry.id}
            className="flex items-start gap-3 text-sm"
            data-testid="activity-item"
            data-kind={entry.kind}
            data-field={entry.field ?? undefined}
          >
            <span className="mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
              <Icon aria-hidden className="size-3.5" />
            </span>
            <div className="grid min-w-0 gap-0.5">
              <p className="break-words">
                {activityMessage(entry, t, formatDate)}
              </p>
              <time
                dateTime={entry.createdAt}
                title={format.dateTime(date, {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
                className="text-xs text-muted-foreground"
                // Relative text depends on "now", which differs between SSR and hydration.
                suppressHydrationWarning
              >
                {format.relativeTime(date, now)}
              </time>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
