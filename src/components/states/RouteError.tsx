"use client";

import { AlertTriangle, RotateCcw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect } from "react";
import { Button } from "@/components/ui/button";

/** VIEW-8: shared body of every error.tsx (translated message + retry). */
export function RouteError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("common.routeError");
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div
      className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-16 text-center"
      role="alert"
      data-testid="route-error"
    >
      <span className="inline-flex size-10 items-center justify-center rounded-full bg-destructive/10">
        <AlertTriangle aria-hidden className="size-5 text-destructive" />
      </span>
      <h1 className="text-lg font-semibold">{t("title")}</h1>
      <p className="text-sm text-muted-foreground">{t("description")}</p>
      {error.digest ? (
        <p className="font-mono text-xs text-muted-foreground">
          {t("reference", { digest: error.digest })}
        </p>
      ) : null}
      <Button onClick={reset} data-testid="route-error-retry">
        <RotateCcw className="size-4" />
        {t("retry")}
      </Button>
    </div>
  );
}
