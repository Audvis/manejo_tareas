import type { StatusCategory, TicketType } from "./enums";

// Feature: subtasks. Hierarchy epic -> bug/task/story -> subtask. The DB
// enforces these rules (private.validate_ticket); the UI mirrors them to
// disable options the DB would reject.

/** Types that can hold subtasks. */
export const SUBTASK_PARENT_TYPES = [
  "bug",
  "task",
  "story",
] as const satisfies readonly TicketType[];

export function canHaveSubtasks(type: TicketType): boolean {
  return (SUBTASK_PARENT_TYPES as readonly TicketType[]).includes(type);
}

/**
 * Whether a ticket of type `current` may change to `next`. `hasChildren`
 * means epic children for an epic and subtasks for bug/task/story.
 */
export function typeChangeAllowed(
  current: TicketType,
  next: TicketType,
  hasChildren: boolean,
): boolean {
  if (current === next) return true;
  // subtask_type_change
  if (current === "subtask" || next === "subtask") return false;
  // epic_has_children / has_subtasks
  if (current === "epic" || next === "epic") return !hasChildren;
  return true;
}

export type Progress = { done: number; total: number; open: number };

export function childProgress(
  children: readonly { statusCategory: StatusCategory }[],
): Progress {
  const done = children.filter((c) => c.statusCategory === "done").length;
  return { done, total: children.length, open: children.length - done };
}

/**
 * Whether a status change closes the ticket: it enters a done-category status
 * from one that is not. Reordering within Done or done -> done does not.
 */
export function closesTicket(
  previous: StatusCategory,
  next: StatusCategory,
): boolean {
  return previous !== "done" && next === "done";
}

/**
 * Open subtasks to warn about after a status change: only when the change
 * closed the ticket. Closing is never blocked.
 */
export function openSubtasksWarning(
  previous: StatusCategory,
  next: StatusCategory,
  openSubtasks: number,
): number {
  return closesTicket(previous, next) && openSubtasks > 0 ? openSubtasks : 0;
}

/** Board and list show subtasks only when asked (`subtasks=1`) or filtered by type. */
export function showSubtasks(params: {
  subtasks?: string | null;
  types?: readonly string[];
}): boolean {
  return params.subtasks === "1" || (params.types ?? []).includes("subtask");
}
