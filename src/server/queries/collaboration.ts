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
  const names = await principalNames([
    ...new Set(rows.map((r) => r.actor_id).filter((id): id is string => !!id)),
  ]);
  return rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    field: r.field,
    oldValue: r.old_value,
    newValue: r.new_value,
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
