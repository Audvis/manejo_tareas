"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

export type MentionMember = {
  id: string;
  displayName: string;
  avatarUrl: string | null;
};

// One fetch per org and page load; members rarely change while typing.
const cache = new Map<string, Promise<MentionMember[]>>();

function loadMembers(orgId: string): Promise<MentionMember[]> {
  let pending = cache.get(orgId);
  if (!pending) {
    pending = (async () => {
      const { data, error } = await createClient()
        .from("organization_members")
        .select(
          "profile:profiles!organization_members_user_id_fkey(id, display_name, avatar_url)",
        )
        .eq("organization_id", orgId);
      if (error) throw error;
      return (data ?? [])
        .flatMap((row) => (row.profile ? [row.profile] : []))
        .map((p) => ({
          id: p.id,
          displayName: p.display_name,
          avatarUrl: p.avatar_url,
        }))
        .sort((a, b) => a.displayName.localeCompare(b.displayName));
    })();
    pending.catch(() => cache.delete(orgId));
    cache.set(orgId, pending);
  }
  return pending;
}

/** Members of the org for @mentions, loaded the first time `enabled` is true. */
export function useOrgMembers(
  orgId: string | null,
  enabled: boolean,
): MentionMember[] {
  const [members, setMembers] = useState<MentionMember[]>([]);
  useEffect(() => {
    if (!orgId || !enabled) return;
    let live = true;
    loadMembers(orgId)
      .then((list) => {
        if (live) setMembers(list);
      })
      .catch(() => {
        // No suggestions; typing still works.
      });
    return () => {
      live = false;
    };
  }, [orgId, enabled]);
  return members;
}
