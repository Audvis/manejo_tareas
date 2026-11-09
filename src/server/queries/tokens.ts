import "server-only";
import { createClient } from "@/lib/supabase/server";
import { toAppError } from "@/server/db/errors";

// TOK-2: the tokens list. token_hash is never selected (no column grant).

export type ApiTokenView = {
  id: string;
  name: string;
  prefix: string;
  creatorName: string | null;
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  revokedAt: string | null;
};

export async function listApiTokens(orgId: string): Promise<ApiTokenView[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("api_tokens")
    .select(
      "id, name, prefix, created_at, expires_at, last_used_at, revoked_at, creator:profiles!api_tokens_created_by_fkey(display_name)",
    )
    .eq("organization_id", orgId)
    .order("revoked_at", { ascending: true, nullsFirst: true })
    .order("created_at", { ascending: false });
  if (error) throw toAppError(error);
  return (data ?? []).map((t) => ({
    id: t.id,
    name: t.name,
    prefix: t.prefix,
    creatorName: t.creator?.display_name ?? null,
    createdAt: t.created_at,
    expiresAt: t.expires_at,
    lastUsedAt: t.last_used_at,
    revokedAt: t.revoked_at,
  }));
}
