import type { ErrorLevel, TicketPriority } from "@/lib/domain/enums";

// design §8.5 (ING-10): ordered rules, first match wins. Priority is computed
// once at ticket creation, so rule changes only affect later tickets (AC 37).

export type PriorityRule = {
  levels?: ErrorLevel[];
  environments?: string[];
  priority: TicketPriority;
};

export const DEFAULT_PRIORITY_RULES: PriorityRule[] = [
  { levels: ["fatal"], priority: "highest" },
  { levels: ["error"], priority: "high" },
  { levels: ["warning"], priority: "medium" },
  { levels: ["info"], priority: "low" },
  { levels: ["debug"], priority: "low" },
];

export function mapPriority(
  level: ErrorLevel,
  environment: string | undefined | null,
  rules: PriorityRule[],
  defaultPriority: TicketPriority,
): TicketPriority {
  for (const rule of rules) {
    const levelOk =
      !rule.levels || rule.levels.length === 0 || rule.levels.includes(level);
    const envOk =
      !rule.environments ||
      rule.environments.length === 0 ||
      rule.environments.includes(environment ?? "");
    if (levelOk && envOk) return rule.priority;
  }
  return defaultPriority;
}
