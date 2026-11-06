"use client";

import { ChevronRight } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { StackFrame } from "@/lib/errors/event-view";
import { cn } from "@/lib/utils";

function location(frame: StackFrame): string {
  const file = frame.filename ?? frame.absPath ?? frame.module ?? "?";
  const line = frame.lineno !== null ? `:${frame.lineno}` : "";
  const col = frame.colno !== null ? `:${frame.colno}` : "";
  return `${file}${line}${col}`;
}

function FrameCode({ frame }: { frame: StackFrame }) {
  const start = (frame.lineno ?? 0) - frame.preContext.length;
  const lines = [
    ...frame.preContext.map((text) => ({ text, current: false })),
    { text: frame.contextLine ?? "", current: true },
    ...frame.postContext.map((text) => ({ text, current: false })),
  ];
  return (
    <pre className="overflow-x-auto bg-muted/60 py-1 text-xs leading-5">
      {lines.map((line, i) => (
        <div
          key={i}
          className={cn(
            "flex gap-3 px-3",
            line.current && "bg-red-500/15 font-medium",
          )}
        >
          <span className="w-10 shrink-0 text-right text-muted-foreground select-none">
            {frame.lineno !== null ? start + i : ""}
          </span>
          <code className="whitespace-pre">{line.text}</code>
        </div>
      ))}
    </pre>
  );
}

/** Collapsible frames, in-app highlighted, innermost first (§8.6). */
export function StackTrace({
  frames,
  raw,
}: {
  frames: StackFrame[];
  raw: string | null;
}) {
  const t = useTranslations("errorsPanel.stack");
  const hasInApp = frames.some((f) => f.inApp);
  const [showAll, setShowAll] = useState(!hasInApp);
  const [open, setOpen] = useState<Set<number>>(() => {
    const first = frames.findIndex((f) => f.inApp);
    return new Set(first >= 0 ? [first] : []);
  });

  if (frames.length === 0) {
    return raw ? (
      <pre className="max-h-80 overflow-auto rounded-md border bg-muted/60 p-3 text-xs">
        {raw}
      </pre>
    ) : null;
  }

  const visible = frames
    .map((frame, index) => ({ frame, index }))
    .filter(({ frame }) => showAll || frame.inApp);

  return (
    <div className="grid gap-2" data-testid="stack-trace">
      <div className="flex items-center justify-between">
        <span className="text-xs text-muted-foreground">
          {t("frames", { count: frames.length })}
        </span>
        {hasInApp ? (
          <Button
            variant="ghost"
            size="sm"
            className="h-7 text-xs"
            onClick={() => setShowAll((v) => !v)}
          >
            {showAll ? t("onlyInApp") : t("showAll")}
          </Button>
        ) : null}
      </div>
      <ol className="divide-y overflow-hidden rounded-md border">
        {visible.map(({ frame, index }) => {
          const expanded = open.has(index);
          const hasCode = frame.contextLine !== null;
          return (
            <li key={index} className={cn(!frame.inApp && "bg-muted/20")}>
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs hover:bg-accent disabled:cursor-default"
                aria-expanded={hasCode ? expanded : undefined}
                disabled={!hasCode}
                onClick={() =>
                  setOpen((prev) => {
                    const next = new Set(prev);
                    if (next.has(index)) next.delete(index);
                    else next.add(index);
                    return next;
                  })
                }
              >
                <ChevronRight
                  aria-hidden
                  className={cn(
                    "size-3.5 shrink-0 transition-transform",
                    expanded && "rotate-90",
                    !hasCode && "invisible",
                  )}
                />
                <span
                  className={cn(
                    "min-w-0 flex-1 truncate font-mono",
                    frame.inApp ? "font-medium" : "text-muted-foreground",
                  )}
                >
                  {location(frame)}
                </span>
                {frame.function ? (
                  <span className="hidden max-w-[40%] truncate font-mono text-muted-foreground sm:inline">
                    {t("in", { fn: frame.function })}
                  </span>
                ) : null}
                {frame.inApp ? (
                  <span className="rounded-sm bg-primary/10 px-1.5 py-0.5 text-[0.65rem] font-semibold text-primary">
                    {t("inApp")}
                  </span>
                ) : null}
              </button>
              {expanded && hasCode ? <FrameCode frame={frame} /> : null}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
