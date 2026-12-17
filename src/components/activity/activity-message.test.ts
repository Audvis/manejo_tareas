import { describe, expect, it } from "vitest";
import type { ActivityEntry } from "@/server/queries/collaboration";
import { activityMessage } from "./activity-message";

const messages: Record<string, string> = {
  "tickets.status.todo": "Por hacer",
  "tickets.status.done": "Hecho",
  "activity.none": "ninguno",
  "activity.changes.status": "{actor} cambió el estado de {from} a {to}",
};

const t = Object.assign(
  (key: string, values: Record<string, string | number> = {}) =>
    (messages[key] ?? key).replace(/\{(\w+)\}/g, (_, k) =>
      String(values[k] ?? ""),
    ),
  { has: (key: string) => key in messages },
);

function statusChange(oldValue: unknown, newValue: unknown): ActivityEntry {
  return {
    id: 1,
    kind: "field_changed",
    field: "status",
    oldValue,
    newValue,
    metadata: {},
    createdAt: "2026-12-17T00:00:00Z",
    actor: { kind: "user", displayName: "Ana" },
  };
}

const message = (entry: ActivityEntry) =>
  activityMessage(entry, t, (iso) => iso);

describe("activityMessage status changes", () => {
  it("translates the default statuses", () => {
    expect(
      message(statusChange({ id: "1", key: "todo" }, { id: "2", key: "done" })),
    ).toBe("Ana cambió el estado de Por hacer a Hecho");
  });

  it("uses the current name of a custom or renamed status", () => {
    expect(
      message(
        statusChange(
          { id: "1", key: "todo", name: "Pendiente" },
          { id: "2", key: "en_espera", name: "En espera" },
        ),
      ),
    ).toBe("Ana cambió el estado de Pendiente a En espera");
  });

  it("makes the key of a deleted custom status readable", () => {
    expect(
      message(
        statusChange({ id: "1", key: "en_espera" }, { id: "2", key: "done" }),
      ),
    ).toBe("Ana cambió el estado de En espera a Hecho");
  });
});
