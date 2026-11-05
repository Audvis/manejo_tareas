import {
  ChevronDown,
  ChevronsDown,
  ChevronsUp,
  ChevronUp,
  Equal,
  type LucideIcon,
} from "lucide-react";
import type { TicketPriority } from "@/lib/domain/enums";
import { cn } from "@/lib/utils";

const ICONS: Record<TicketPriority, { Icon: LucideIcon; className: string }> = {
  lowest: { Icon: ChevronsDown, className: "text-sky-500" },
  low: { Icon: ChevronDown, className: "text-sky-600 dark:text-sky-400" },
  medium: { Icon: Equal, className: "text-amber-500" },
  high: { Icon: ChevronUp, className: "text-orange-600 dark:text-orange-400" },
  highest: { Icon: ChevronsUp, className: "text-red-600 dark:text-red-400" },
};

/** Decorative priority icon; pair it with the translated label. */
export function PriorityIcon({
  priority,
  className,
}: {
  priority: TicketPriority;
  className?: string;
}) {
  const { Icon, className: tone } = ICONS[priority];
  return (
    <Icon aria-hidden className={cn("size-4 shrink-0", tone, className)} />
  );
}
