"use client";

import { Inbox, RotateCw } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { useActionRunner } from "@/components/forms/use-action-runner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { DeliveryStatus } from "@/lib/domain/enums";
import { retryIntegrationDeliveries } from "@/server/actions/integrations";
import type { DeliveryView } from "@/server/queries/integrations";

export type DeliveryRow = DeliveryView & { retryable: boolean };

const STATUS_VARIANT: Record<
  DeliveryStatus,
  "default" | "secondary" | "destructive" | "outline"
> = {
  processed: "default",
  pending: "secondary",
  ignored: "outline",
  failed: "destructive",
};

/** `code:detail` → [code, detail]. */
function splitCode(value: string): [string, string] {
  const i = value.indexOf(":");
  return i < 0 ? [value, ""] : [value.slice(0, i), value.slice(i + 1)];
}

/**
 * §10 / §4.7: the 50 latest deliveries with translated status, reason and
 * error code, the technical detail collapsed, and the ING-7 retry buttons.
 */
export function DeliveryLog({
  orgId,
  integrationId,
  deliveries,
}: {
  orgId: string;
  integrationId: string;
  deliveries: DeliveryRow[];
}) {
  const t = useTranslations("integrations");
  const format = useFormatter();
  const { pending, run } = useActionRunner();
  const anyRetryable = deliveries.some((d) => d.retryable);

  function retry(deliveryIds: string[] | "all_retryable") {
    run(
      () => retryIntegrationDeliveries({ orgId, integrationId, deliveryIds }),
      {
        onSuccess: (results) => {
          const attempted = results.filter((r) => r.status !== "skipped");
          toast.success(
            t("deliveries.retried", {
              processed: attempted.filter((r) => r.status === "processed")
                .length,
              total: attempted.length,
            }),
          );
        },
      },
    );
  }

  const reasonText = (reason: string) => {
    const [code, detail] = splitCode(reason);
    const key = `reason.${code}`;
    const label = t.has(key) ? t(key) : code;
    return detail ? `${label}: ${detail}` : label;
  };
  const errorText = (error: string) => {
    const [code] = splitCode(error);
    const key = `error.${code}`;
    return t.has(key) ? t(key) : t("error.internal_error");
  };

  return (
    <div className="grid gap-3">
      {anyRetryable ? (
        <div className="flex justify-end">
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => retry("all_retryable")}
            data-testid="retry-all"
          >
            <RotateCw className="size-4" />
            {t("deliveries.retryAll")}
          </Button>
        </div>
      ) : null}
      {deliveries.length === 0 ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed px-6 py-10 text-center">
          <Inbox className="size-6 text-muted-foreground" />
          <p className="text-sm text-muted-foreground">
            {t("deliveries.empty")}
          </p>
        </div>
      ) : (
        <ul className="divide-y rounded-lg border" data-testid="delivery-log">
          {deliveries.map((d) => (
            <li
              key={d.id}
              className="grid gap-2 px-4 py-3"
              data-testid={`delivery-${d.id}`}
              data-status={d.status}
            >
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant={STATUS_VARIANT[d.status]}
                  className="font-normal"
                >
                  {t(`status.${d.status}`)}
                </Badge>
                <span
                  className="text-xs text-muted-foreground"
                  suppressHydrationWarning
                >
                  {format.dateTime(new Date(d.receivedAt), {
                    dateStyle: "medium",
                    timeStyle: "medium",
                  })}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t("deliveries.attempts", { count: d.attempts })}
                </span>
                <code className="min-w-0 truncate font-mono text-xs text-muted-foreground">
                  {d.deliveryKey}
                </code>
                {d.retryable ? (
                  <Button
                    variant="ghost"
                    size="xs"
                    className="ml-auto"
                    disabled={pending}
                    onClick={() => retry([d.id])}
                    data-testid={`retry-${d.id}`}
                  >
                    <RotateCw className="size-3" />
                    {t("deliveries.retry")}
                  </Button>
                ) : null}
              </div>
              {d.statusReason ? (
                <p className="text-sm">{reasonText(d.statusReason)}</p>
              ) : null}
              {d.lastError ? (
                <details className="text-sm">
                  <summary className="cursor-pointer text-destructive">
                    {errorText(d.lastError)}
                  </summary>
                  <div className="mt-2 grid gap-1">
                    <span className="text-xs text-muted-foreground">
                      {t("deliveries.technical")}
                    </span>
                    <pre className="overflow-x-auto rounded-md border bg-muted p-2 font-mono text-xs break-all whitespace-pre-wrap">
                      {d.lastError}
                    </pre>
                  </div>
                </details>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
