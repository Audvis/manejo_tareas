"use client";

import { Check, ChevronRight, Copy, ShieldAlert } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { useErrorMessage } from "@/components/forms/use-action-runner";
import { Button } from "@/components/ui/button";
import { getRawPayload } from "@/server/actions/tickets";
import { cn } from "@/lib/utils";

type Loaded = { text: string | null; truncated: boolean; size: number };

/** Collapsed by default; the payload is fetched only when expanded (§10). */
export function RawPayload({
  orgId,
  eventId,
}: {
  orgId: string;
  eventId: string;
}) {
  const t = useTranslations("errorsPanel.raw");
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState<{ id: string; data: Loaded } | null>(
    null,
  );
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();
  const data = loaded?.id === eventId ? loaded.data : null;

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !data) {
      startTransition(async () => {
        const result = await getRawPayload({ orgId, eventId });
        if (result.ok) setLoaded({ id: eventId, data: result.data });
        else toast.error(errorMessage(result.error));
      });
    }
  }

  async function copy() {
    if (!data?.text) return;
    await navigator.clipboard.writeText(data.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="grid gap-2" data-testid="raw-payload">
      <Button
        variant="outline"
        size="sm"
        className="justify-start"
        aria-expanded={open}
        onClick={toggle}
        data-testid="raw-toggle"
      >
        <ChevronRight
          className={cn("size-4 transition-transform", open && "rotate-90")}
        />
        {open ? t("hide") : t("show")}
      </Button>
      {open ? (
        <div className="grid gap-2">
          <p className="flex items-start gap-2 rounded-md bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
            <ShieldAlert aria-hidden className="mt-0.5 size-4 shrink-0" />
            {t("piiNotice")}
          </p>
          {pending && !data ? (
            <div className="h-32 animate-pulse rounded-md bg-muted" />
          ) : data?.text ? (
            <>
              <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  {data.truncated
                    ? t("truncated", {
                        size: format.number(data.size / (1024 * 1024), {
                          maximumFractionDigits: 1,
                        }),
                      })
                    : t("size", {
                        size: format.number(data.size / 1024, {
                          maximumFractionDigits: 1,
                        }),
                      })}
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  className="h-7"
                  onClick={() => void copy()}
                  data-testid="raw-copy"
                >
                  {copied ? (
                    <Check className="size-3.5" />
                  ) : (
                    <Copy className="size-3.5" />
                  )}
                  {copied ? t("copied") : t("copy")}
                </Button>
              </div>
              <pre
                className="max-h-96 overflow-auto rounded-md border bg-muted/60 p-3 text-xs"
                data-testid="raw-content"
              >
                {data.text}
              </pre>
            </>
          ) : data ? (
            <p className="text-xs text-muted-foreground">{t("empty")}</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
