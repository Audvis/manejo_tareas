import { describe, expect, it } from "vitest";
import { decideDedupAction, type GroupState } from "./dedup";

const now = new Date("2026-10-30T12:00:00Z");
const minutesAgo = (m: number) => new Date(now.getTime() - m * 60_000);

function open(overrides: Partial<NonNullable<GroupState>> = {}): GroupState {
  return {
    version: 3,
    ticket: { id: "t1", statusCategory: "todo" },
    lastCommentAt: null,
    countAtLastComment: 1,
    occurrenceCount: 1,
    ...overrides,
  };
}

describe("decideDedupAction (§8.4)", () => {
  it("no group → create group and ticket", () => {
    expect(decideDedupAction(null, now, 60, 1)).toEqual({
      kind: "create_group_and_ticket",
    });
  });

  it("group whose ticket was deleted → recreate the ticket", () => {
    expect(decideDedupAction(open({ ticket: null }), now, 60, 1)).toEqual({
      kind: "create_ticket_for_existing_group",
    });
  });

  it("done ticket → reopen", () => {
    expect(
      decideDedupAction(
        open({ ticket: { id: "t1", statusCategory: "done" } }),
        now,
        60,
        1,
      ),
    ).toEqual({ kind: "reopen" });
  });

  it("open ticket, first repeat → increment with a comment", () => {
    expect(decideDedupAction(open(), now, 60, 1)).toEqual({
      kind: "increment",
      comment: true,
    });
    expect(
      decideDedupAction(
        open({ ticket: { id: "t1", statusCategory: "in_progress" } }),
        now,
        60,
        1,
      ),
    ).toEqual({ kind: "increment", comment: true });
  });

  it("within the window → no comment; after it → comment", () => {
    const within = open({ lastCommentAt: minutesAgo(59), occurrenceCount: 5 });
    const after = open({ lastCommentAt: minutesAgo(60), occurrenceCount: 5 });
    expect(decideDedupAction(within, now, 60, 1)).toEqual({
      kind: "increment",
      comment: false,
    });
    expect(decideDedupAction(after, now, 60, 1)).toEqual({
      kind: "increment",
      comment: true,
    });
  });

  it("AC 34: four occurrences within the window → count 4 and one comment", () => {
    let state: GroupState = null;
    let comments = 0;
    let count = 0;
    for (let i = 0; i < 4; i++) {
      const at = new Date(now.getTime() + i * 60_000);
      const action = decideDedupAction(state, at, 60, 1);
      count += 1;
      if (action.kind === "create_group_and_ticket") {
        state = {
          version: 0,
          ticket: { id: "t1", statusCategory: "todo" },
          lastCommentAt: null,
          countAtLastComment: count,
          occurrenceCount: count,
        };
        continue;
      }
      expect(action.kind).toBe("increment");
      if (action.kind === "increment" && action.comment) {
        comments += 1;
        state = { ...state!, lastCommentAt: at, countAtLastComment: count };
      }
      state = {
        ...state!,
        version: state!.version + 1,
        occurrenceCount: count,
      };
    }
    expect(count).toBe(4);
    expect(comments).toBe(1);
  });
});
