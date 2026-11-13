import { describe, expect, it } from "vitest";
import { createTicketSchema } from "./schemas";
import {
  canHaveSubtasks,
  childProgress,
  closesTicket,
  openSubtasksWarning,
  showSubtasks,
  typeChangeAllowed,
} from "./subtasks";

describe("canHaveSubtasks", () => {
  it("allows bug, task and story only", () => {
    expect(canHaveSubtasks("bug")).toBe(true);
    expect(canHaveSubtasks("task")).toBe(true);
    expect(canHaveSubtasks("story")).toBe(true);
    expect(canHaveSubtasks("epic")).toBe(false);
    expect(canHaveSubtasks("subtask")).toBe(false);
  });
});

describe("typeChangeAllowed", () => {
  it("never converts to or from a subtask", () => {
    expect(typeChangeAllowed("subtask", "task", false)).toBe(false);
    expect(typeChangeAllowed("task", "subtask", false)).toBe(false);
    expect(typeChangeAllowed("epic", "subtask", false)).toBe(false);
    expect(typeChangeAllowed("subtask", "subtask", false)).toBe(true);
  });

  it("blocks becoming an epic while the ticket has subtasks", () => {
    expect(typeChangeAllowed("task", "epic", true)).toBe(false);
    expect(typeChangeAllowed("task", "epic", false)).toBe(true);
  });

  it("blocks an epic with children from changing type", () => {
    expect(typeChangeAllowed("epic", "story", true)).toBe(false);
    expect(typeChangeAllowed("epic", "story", false)).toBe(true);
  });

  it("lets bug, task and story switch freely", () => {
    expect(typeChangeAllowed("bug", "story", true)).toBe(true);
    expect(typeChangeAllowed("story", "task", true)).toBe(true);
  });
});

describe("childProgress", () => {
  it("counts done and open children", () => {
    expect(
      childProgress([
        { statusCategory: "done" },
        { statusCategory: "todo" },
        { statusCategory: "in_progress" },
        { statusCategory: "done" },
      ]),
    ).toEqual({ done: 2, total: 4, open: 2 });
    expect(childProgress([])).toEqual({ done: 0, total: 0, open: 0 });
  });
});

describe("openSubtasksWarning", () => {
  it("warns only when the move closes a ticket with open subtasks", () => {
    expect(openSubtasksWarning("todo", "done", 2)).toBe(2);
    expect(openSubtasksWarning("in_progress", "done", 1)).toBe(1);
    expect(openSubtasksWarning("todo", "done", 0)).toBe(0);
    expect(openSubtasksWarning("todo", "in_progress", 3)).toBe(0);
  });
  it("does not warn on a move within Done or between done statuses", () => {
    expect(openSubtasksWarning("done", "done", 2)).toBe(0);
    expect(closesTicket("done", "done")).toBe(false);
    expect(closesTicket("done", "todo")).toBe(false);
    expect(closesTicket("todo", "done")).toBe(true);
  });
});

describe("showSubtasks", () => {
  it("is off by default and on with subtasks=1 or a subtask type filter", () => {
    expect(showSubtasks({})).toBe(false);
    expect(showSubtasks({ subtasks: "0" })).toBe(false);
    expect(showSubtasks({ subtasks: "1" })).toBe(true);
    expect(showSubtasks({ types: ["bug"] })).toBe(false);
    expect(showSubtasks({ types: ["bug", "subtask"] })).toBe(true);
  });
});

describe("createTicketSchema", () => {
  const base = {
    orgId: "10000000-0000-4000-8000-000000000001",
    projectId: "20000000-0000-4000-8000-000000000001",
    title: "Sub",
    priority: "medium",
    assigneeId: null,
    dueDate: null,
    labels: [],
  } as const;

  it("requires a parent for a subtask", () => {
    const result = createTicketSchema.safeParse({
      ...base,
      type: "subtask",
      parentId: null,
    });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["parentId"]);
  });

  it("accepts a subtask with a parent and other types without one", () => {
    expect(
      createTicketSchema.safeParse({
        ...base,
        type: "subtask",
        parentId: "50000000-0000-4000-8000-000000000010",
      }).success,
    ).toBe(true);
    expect(
      createTicketSchema.safeParse({ ...base, type: "task", parentId: null })
        .success,
    ).toBe(true);
  });
});
