import "server-only";
import type { ActivityKind } from "@/lib/domain/enums";
import { createClient } from "@/lib/supabase/server";

export type AttachmentView = {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
  uploadedBy: string;
  uploaderName: string | null;
};

export type ActorKind = "user" | "api_token" | "integration" | "system";

export type ActivityEntry = {
  id: number;
  kind: ActivityKind;
  field: string | null;
  oldValue: unknown;
  newValue: unknown;
  metadata: Record<string, unknown>;
  createdAt: string;
  actor: { kind: ActorKind; displayName: string | null };
};

const ACTIVITY_LIMIT = 200;

async function principalNames(
  ids: string[],
): Promise<Map<string, { kind: string; displayName: string }>> {
  const out = new Map<string, { kind: string; displayName: string }>();
  if (ids.length === 0) return out;
  const supabase = await createClient();
  const { data } = await supabase
    .from("principals")
    .select("id, kind, display_name")
    .in("id", ids);
  for (const p of data ?? []) {
    out.set(p.id, { kind: p.kind, displayName: p.display_name });
  }
  return out;
}

export async function listAttachments(
  orgId: string,
  ticketId: string,
): Promise<AttachmentView[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("attachments")
    .select("id, file_name, mime_type, size_bytes, created_at, uploaded_by")
    .eq("organization_id", orgId)
    .eq("ticket_id", ticketId)
    .order("created_at");
  const rows = data ?? [];
  const names = await principalNames([
    ...new Set(rows.map((r) => r.uploaded_by)),
  ]);
  return rows.map((r) => ({
    id: r.id,
    fileName: r.file_name,
    mimeType: r.mime_type,
    sizeBytes: r.size_bytes,
    createdAt: r.created_at,
    uploadedBy: r.uploaded_by,
    uploaderName: names.get(r.uploaded_by)?.displayName ?? null,
  }));
}

/** Status activity values are `{ id, key }`; custom statuses have a name. */
function statusId(value: unknown): string | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const id = (value as Record<string, unknown>).id;
  return typeof id === "string" ? id : null;
}

/** Current custom names of the statuses referenced by activity values. */
async function currentStatusNames(
  values: unknown[],
): Promise<Map<string, string>> {
  const ids = [
    ...new Set(values.map(statusId).filter((id): id is string => !!id)),
  ];
  const out = new Map<string, string>();
  if (ids.length === 0) return out;
  const supabase = await createClient();
  const { data } = await supabase
    .from("project_statuses")
    .select("id, name")
    .in("id", ids);
  for (const s of data ?? []) if (s.name) out.set(s.id, s.name);
  return out;
}

/** Adds the status's current name, when it has one, to an activity value. */
function withStatusName<T>(value: T, statusNames: Map<string, string>): T {
  const id = statusId(value);
  const name = id ? statusNames.get(id) : undefined;
  return name ? ({ ...(value as object), name } as T) : value;
}

/** COL-4: the newest entries of the ticket, oldest first. */
export async function listActivity(
  orgId: string,
  ticketId: string,
): Promise<ActivityEntry[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("activity")
    .select(
      "id, kind, field, old_value, new_value, metadata, created_at, actor_id, actor_kind",
    )
    .eq("organization_id", orgId)
    .eq("ticket_id", ticketId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(ACTIVITY_LIMIT);
  const rows = (data ?? []).reverse();
  const statusValues = rows
    .filter((r) => r.field === "status")
    .flatMap((r) => [r.old_value, r.new_value]);
  const [names, statusNames] = await Promise.all([
    principalNames([
      ...new Set(
        rows.map((r) => r.actor_id).filter((id): id is string => !!id),
      ),
    ]),
    currentStatusNames(statusValues),
  ]);
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    field: r.field,
    oldValue:
      r.field === "status"
        ? withStatusName(r.old_value, statusNames)
        : r.old_value,
    newValue:
      r.field === "status"
        ? withStatusName(r.new_value, statusNames)
        : r.new_value,
    metadata:
      typeof r.metadata === "object" &&
      r.metadata !== null &&
      !Array.isArray(r.metadata)
        ? (r.metadata as Record<string, unknown>)
        : {},
    createdAt: r.created_at,
    actor: {
      kind: (r.actor_kind as ActorKind) ?? "system",
      displayName: r.actor_id
        ? (names.get(r.actor_id)?.displayName ?? null)
        : null,
    },
  }));
}
