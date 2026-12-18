"use client";

import { Eye, EyeOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useState } from "react";
import { useActionRunner } from "@/components/forms/use-action-runner";
import { Button } from "@/components/ui/button";
import { setWatching } from "@/server/actions/notifications";

/** Watch or unwatch a ticket: watchers hear about its comments and status changes. */
export function WatchButton({
  orgId,
  ticketId,
  watching: initialWatching,
  count: initialCount,
}: {
  orgId: string;
  ticketId: string;
  watching: boolean;
  count: number;
}) {
  const t = useTranslations("notifications.watch");
  const { pending, run } = useActionRunner();
  const [watching, setWatchingState] = useState(initialWatching);
  const [count, setCount] = useState(initialCount);
  const hintId = useId();

  function toggle() {
    const next = !watching;
    setWatchingState(next);
    setCount((c) => Math.max(0, c + (next ? 1 : -1)));
    run(() => setWatching({ orgId, ticketId, watch: next }), {
      onError: () => {
        setWatchingState(!next);
        setCount((c) => Math.max(0, c + (next ? -1 : 1)));
      },
    });
  }

  return (
    <div className="flex items-center justify-between gap-2">
      <Button
        variant={watching ? "secondary" : "outline"}
        size="sm"
        onClick={toggle}
        disabled={pending}
        aria-pressed={watching}
        aria-describedby={hintId}
        data-testid="watch-button"
      >
        {watching ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
        {watching ? t("unwatch") : t("watch")}
      </Button>
      <span
        className="text-xs text-muted-foreground"
        data-testid="watcher-count"
      >
        {t("count", { count })}
      </span>
      <span id={hintId} className="sr-only">
        {t("hint")}
      </span>
    </div>
  );
}
