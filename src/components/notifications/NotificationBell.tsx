"use client";

import { Bell, CheckCheck } from "lucide-react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Link } from "@/i18n/navigation";
import { bareName } from "@/lib/domain/principal";
import { plainExcerpt } from "@/lib/notifications/mentions";
import { createClient } from "@/lib/supabase/client";
import type { Database } from "@/lib/supabase/database.types";
import { cn } from "@/lib/utils";
import { markNotificationsRead } from "@/server/actions/notifications";

type NotificationKind = Database["public"]["Enums"]["notification_kind"];

export type NotificationItem = {
  id: number;
  kind: NotificationKind;
  ticketKey: string;
  ticketTitle: string;
  actorKind: string;
  actorName: string | null;
  data: Record<string, unknown>;
  readAt: string | null;
  createdAt: string;
};

const PAGE = 30;

function obj(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/**
 * The bell in the top bar: the newest notifications of this org, an unread
 * count, and live updates over Realtime (RLS limits them to your own rows).
 */
export function NotificationBell({
  orgId,
  orgSlug,
  userId,
}: {
  orgId: string;
  orgSlug: string;
  userId: string;
}) {
  const t = useTranslations("notifications");
  const tStatus = useTranslations("tickets.status");
  const tPrincipal = useTranslations("tickets.principal");
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);

  const load = useCallback(async () => {
    const supabase = createClient();
    const [list, count] = await Promise.all([
      supabase
        .from("notifications")
        .select(
          "id, kind, ticket_key, ticket_title, actor_kind, actor_name, data, read_at, created_at",
        )
        .eq("organization_id", orgId)
        .order("id", { ascending: false })
        .limit(PAGE),
      supabase
        .from("notifications")
        .select("id", { count: "exact", head: true })
        .eq("organization_id", orgId)
        .is("read_at", null),
    ]);
    if (list.data) {
      setItems(
        list.data.map((n) => ({
          id: n.id,
          kind: n.kind,
          ticketKey: n.ticket_key,
          ticketTitle: n.ticket_title,
          actorKind: n.actor_kind,
          actorName: n.actor_name,
          data: obj(n.data),
          readAt: n.read_at,
          createdAt: n.created_at,
        })),
      );
    }
    if (typeof count.count === "number") setUnread(count.count);
  }, [orgId]);

  useEffect(() => {
    const supabase = createClient();
    let disposed = false;
    const channel = supabase.channel(`notifications:${userId}:${orgId}`).on(
      "postgres_changes",
      {
        event: "*",
        schema: "public",
        table: "notifications",
        filter: `recipient_id=eq.${userId}`,
      },
      () => void load(),
    );

    // As on the board: hand the user's JWT to Realtime before joining, or the
    // subscriber is anonymous and RLS rejects the subscription.
    void supabase.auth.getSession().then(async ({ data }) => {
      if (disposed) return;
      if (data.session)
        await supabase.realtime.setAuth(data.session.access_token);
      if (disposed) return;
      // Load once subscribed, after any reconnect, and even if Realtime fails.
      channel.subscribe((status) => {
        if (status !== "CLOSED") void load();
      });
    });

    return () => {
      disposed = true;
      void supabase.removeChannel(channel);
    };
  }, [load, orgId, userId]);

  function markRead(ids?: number[]) {
    const stamp = new Date().toISOString();
    setItems((list) =>
      list.map((n) =>
        !n.readAt && (!ids || ids.includes(n.id)) ? { ...n, readAt: stamp } : n,
      ),
    );
    setUnread((count) =>
      ids
        ? Math.max(
            0,
            count - items.filter((n) => !n.readAt && ids.includes(n.id)).length,
          )
        : 0,
    );
    void markNotificationsRead({ orgId, ids }).then((result) => {
      if (!result.ok) void load();
    });
  }

  function actor(n: NotificationItem): string {
    if (!n.actorName) return tPrincipal("system");
    return n.actorKind === "user"
      ? n.actorName
      : bareName(n.actorKind, n.actorName);
  }

  function statusName(n: NotificationItem): string {
    const status = obj(n.data.status);
    if (typeof status.name === "string" && status.name) return status.name;
    const key = typeof status.key === "string" ? status.key : "";
    return tStatus.has(key) ? tStatus(key) : key.replace(/_/g, " ");
  }

  function message(n: NotificationItem) {
    const values = {
      actor: actor(n),
      key: n.ticketKey,
      status: statusName(n),
      b: (chunks: React.ReactNode) => (
        <span className="font-medium text-foreground">{chunks}</span>
      ),
    };
    if (n.kind === "mentioned" && n.data.source === "description") {
      return t.rich("kind.mentionedDescription", values);
    }
    return t.rich(`kind.${n.kind}`, values);
  }

  const badge = unread > 99 ? "99+" : String(unread);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={
            unread > 0 ? t("labelUnread", { count: unread }) : t("label")
          }
          data-testid="notification-bell"
        >
          <Bell className="size-4" />
          {unread > 0 ? (
            <span
              className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-destructive px-1 text-[10px] leading-4 font-semibold text-white"
              aria-hidden
              data-testid="notification-count"
            >
              {badge}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[22rem] p-0">
        <div className="flex items-center justify-between gap-2 border-b px-3 py-2">
          <h2 className="text-sm font-semibold">{t("title")}</h2>
          <Button
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-xs"
            disabled={unread === 0}
            onClick={() => markRead()}
            data-testid="notifications-read-all"
          >
            <CheckCheck className="size-3.5" />
            {t("markAllRead")}
          </Button>
        </div>
        {items.length === 0 ? (
          <p className="px-3 py-8 text-center text-sm text-muted-foreground">
            {t("empty")}
          </p>
        ) : (
          <ScrollArea className="max-h-[26rem]">
            <ul className="divide-y" data-testid="notification-list">
              {items.map((n) => {
                const excerpt =
                  typeof n.data.excerpt === "string"
                    ? plainExcerpt(n.data.excerpt, 120)
                    : "";
                return (
                  <li key={n.id}>
                    <Link
                      href={`/${orgSlug}/browse/${n.ticketKey}`}
                      className={cn(
                        "flex gap-2 px-3 py-2.5 text-sm hover:bg-accent",
                        !n.readAt && "bg-primary/5",
                      )}
                      onClick={() => {
                        if (!n.readAt) markRead([n.id]);
                        setOpen(false);
                      }}
                      data-testid="notification-item"
                      data-unread={n.readAt ? undefined : ""}
                    >
                      <span
                        className={cn(
                          "mt-1.5 size-2 shrink-0 rounded-full",
                          n.readAt ? "bg-transparent" : "bg-primary",
                        )}
                        aria-hidden
                      />
                      <span className="grid min-w-0 gap-0.5">
                        <span className="text-muted-foreground">
                          {message(n)}
                        </span>
                        <span className="truncate">{n.ticketTitle}</span>
                        {excerpt ? (
                          <span className="line-clamp-2 text-xs text-muted-foreground">
                            {excerpt}
                          </span>
                        ) : null}
                        <time
                          dateTime={n.createdAt}
                          className="text-xs text-muted-foreground"
                        >
                          {format.relativeTime(
                            new Date(n.createdAt),
                            // `now` ticks once a minute: never say "in 9 seconds".
                            Math.max(now.getTime(), Date.parse(n.createdAt)),
                          )}
                        </time>
                      </span>
                      {!n.readAt ? (
                        <span className="sr-only">{t("unread")}</span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </ScrollArea>
        )}
      </PopoverContent>
    </Popover>
  );
}
