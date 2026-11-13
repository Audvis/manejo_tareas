import {
  Bookmark,
  Bug,
  CheckSquare,
  CornerDownRight,
  Zap,
  type LucideIcon,
} from "lucide-react";
import type { TicketType } from "@/lib/domain/enums";
import { cn } from "@/lib/utils";

const ICONS: Record<TicketType, { Icon: LucideIcon; className: string }> = {
  bug: { Icon: Bug, className: "bg-red-500/15 text-red-600 dark:text-red-400" },
  task: {
    Icon: CheckSquare,
    className: "bg-sky-500/15 text-sky-600 dark:text-sky-400",
  },
  story: {
    Icon: Bookmark,
    className: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  },
  epic: {
    Icon: Zap,
    className: "bg-violet-500/15 text-violet-600 dark:text-violet-400",
  },
  subtask: {
    Icon: CornerDownRight,
    className: "bg-teal-500/15 text-teal-600 dark:text-teal-400",
  },
};

/** Decorative type icon; pair it with the translated label for screen readers. */
export function TicketTypeIcon({
  type,
  className,
}: {
  type: TicketType;
  className?: string;
}) {
  const { Icon, className: tone } = ICONS[type];
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-5 shrink-0 items-center justify-center rounded",
        tone,
        className,
      )}
    >
      <Icon className="size-3.5" />
    </span>
  );
}
