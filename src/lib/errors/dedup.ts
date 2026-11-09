import type { StatusCategory } from "@/lib/domain/enums";

// design §8.4 (ING-9, QUAL-4): the pure dedup decision. Atomicity is enforced
// by apply_error_occurrence (version CAS + ticket lock); this function only
// decides what to ask for.

export type GroupState = null | {
  version: number;
  ticket: null | { id: string; statusCategory: StatusCategory };
  lastCommentAt: Date | null;
  countAtLastComment: number;
  occurrenceCount: number;
};

export type DedupAction =
  | { kind: "create_group_and_ticket" }
  | { kind: "create_ticket_for_existing_group" }
  | { kind: "increment"; comment: boolean }
  | { kind: "reopen" };

export function decideDedupAction(
  state: GroupState,
  now: Date,
  windowMinutes: number,
  addCount: number,
): DedupAction {
  if (state === null) return { kind: "create_group_and_ticket" };
  if (state.ticket === null)
    return { kind: "create_ticket_for_existing_group" };
  if (state.ticket.statusCategory === "done") return { kind: "reopen" };
  const comment =
    state.lastCommentAt === null
      ? state.occurrenceCount + addCount > 1
      : now.getTime() - state.lastCommentAt.getTime() >= windowMinutes * 60_000;
  return { kind: "increment", comment };
}
