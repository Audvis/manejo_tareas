import { bareName } from "@/lib/domain/principal";
import type { ActivityEntry } from "@/server/queries/collaboration";

// design §6.3 / COL-4: one translated ICU sentence per activity row.

type Translate = {
  (key: string, values?: Record<string, string | number>): string;
  has: (key: string) => boolean;
};

const FIELD_LABEL: Record<string, string> = {
  title: "title",
  description: "description",
  status: "status",
  priority: "priority",
  assignee: "assignee",
  due_date: "dueDate",
  parent: "parent",
  type: "type",
};

function obj(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string | null {
  if (typeof value === "string" && value !== "") return value;
  if (typeof value === "number") return String(value);
  return null;
}

export function actorLabel(
  actor: ActivityEntry["actor"],
  t: Translate,
): string {
  if (actor.kind === "system") return t("tickets.principal.system");
  const name = actor.displayName
    ? bareName(actor.kind, actor.displayName)
    : t("activity.unknownActor");
  if (actor.kind === "user") return name;
  return `${t(`tickets.principal.${actor.kind}`)}: ${name}`;
}

function enumLabel(t: Translate, ns: string, value: string): string {
  const key = `${ns}.${value}`;
  return t.has(key) ? t(key) : value;
}

/** Human-readable value of one side of a field change, or the "none" word. */
function fieldValue(
  field: string,
  value: unknown,
  t: Translate,
  formatDate: (iso: string) => string,
): string {
  const none = t("activity.none");
  if (value === null || value === undefined) return none;
  switch (field) {
    case "status": {
      // Custom statuses carry their current name; a deleted one shows its key.
      const status = obj(value);
      const name = text(status?.name);
      if (name) return name;
      const key = text(status?.key);
      if (!key) return none;
      if (t.has(`tickets.status.${key}`)) return t(`tickets.status.${key}`);
      // A deleted custom status: its key, made readable ("en_espera" → "En espera").
      const words = key.replace(/_/g, " ");
      return words.charAt(0).toUpperCase() + words.slice(1);
    }
    case "priority":
      return text(value)
        ? enumLabel(t, "tickets.priority", String(value))
        : none;
    case "type":
      return text(value) ? enumLabel(t, "tickets.type", String(value)) : none;
    case "assignee":
      return text(obj(value)?.display_name) ?? none;
    case "parent":
      return text(obj(value)?.key) ?? none;
    case "due_date": {
      const iso = text(value);
      return iso ? formatDate(iso) : none;
    }
    default:
      return text(value) ?? none;
  }
}

export function activityMessage(
  entry: ActivityEntry,
  t: Translate,
  formatDate: (iso: string) => string,
): string {
  const actor = actorLabel(entry.actor, t);
  const meta = entry.metadata;
  switch (entry.kind) {
    case "field_changed": {
      const field = entry.field ?? "";
      const specific = `activity.changes.${field}`;
      const from = fieldValue(field, entry.oldValue, t, formatDate);
      const to = fieldValue(field, entry.newValue, t, formatDate);
      if (t.has(specific)) return t(specific, { actor, from, to });
      const label = FIELD_LABEL[field];
      return t("activity.field_changed", {
        actor,
        field: label ? t(`tickets.fields.${label}`) : field,
      });
    }
    case "label_added":
    case "label_removed":
      return t(`activity.${entry.kind}`, {
        actor,
        label: text(meta.name) ?? t("activity.none"),
      });
    case "comment_added":
      return meta.system_kind
        ? t("activity.systemComment", { actor })
        : t("activity.comment_added", { actor });
    case "attachment_added":
    case "attachment_removed":
      return t(`activity.${entry.kind}`, {
        actor,
        file: text(meta.file_name) ?? t("activity.none"),
      });
    case "ticket_deleted":
      return t("activity.ticket_deleted", {
        actor,
        key: text(obj(entry.oldValue)?.key) ?? "",
      });
    case "external_signal": {
      const signal = text(meta.signal) ?? "";
      return t("activity.external_signal", {
        actor,
        signal: enumLabel(t, "activity.signal", signal),
      });
    }
    default:
      return t(`activity.${entry.kind}`, { actor });
  }
}
