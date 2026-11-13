import { describe, expect, it } from "vitest";
import { type TicketCardData, upsertCard } from "./cards";

function card(
  id: string,
  type: TicketCardData["type"],
  title = id,
): TicketCardData {
  return {
    id,
    projectId: "20000000-0000-4000-8000-000000000001",
    key: `OPS-${id}`,
    number: Number(id),
    type,
    title,
    statusId: "s1",
    statusKey: "todo",
    statusCategory: "todo",
    priority: "medium",
    assigneeId: null,
    assigneeName: null,
    assigneeAvatarUrl: null,
    dueDate: null,
    source: "manual",
    rank: "a0",
    labels: [],
    errorCount: null,
    createdAt: "2026-11-13T00:00:00Z",
    updatedAt: "2026-11-13T00:00:00Z",
    parentId: type === "subtask" ? "1" : null,
    parentKey: type === "subtask" ? "OPS-1" : null,
  };
}

describe("upsertCard (board realtime INSERT/UPDATE)", () => {
  const board = new Map([["1", card("1", "story")]]);

  it("ignores a hidden subtask's insert or update", () => {
    const next = upsertCard(board, card("2", "subtask", "edited"), false);
    expect(next).toBe(board);
    expect(next.has("2")).toBe(false);
  });

  it("adds the subtask when subtasks are shown", () => {
    const next = upsertCard(board, card("2", "subtask"), true);
    expect(next.get("2")?.type).toBe("subtask");
    expect(board.has("2")).toBe(false);
  });

  it("always applies other ticket types", () => {
    const next = upsertCard(board, card("1", "story", "renamed"), false);
    expect(next.get("1")?.title).toBe("renamed");
    expect(upsertCard(board, card("3", "bug"), false).has("3")).toBe(true);
  });
});
