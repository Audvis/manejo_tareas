"use server";

import { byteaHex, generateApiToken } from "@/lib/crypto/tokens";
import {
  createTokenSchema,
  renameTokenSchema,
  tokenRefSchema,
} from "@/lib/domain/schemas";
import { createClient } from "@/lib/supabase/server";
import { requireOrgRole } from "@/server/auth/require";
import { AppError, toAppError } from "@/server/db/errors";
import { withAction } from "./_with-action";

// design §4.5 TOK-1…4: admins create, rename and revoke API tokens with the
// user client (RLS: admin only). Only the hash and the prefix are stored; the
// full token is returned once by createToken and never again.

const DAY_MS = 24 * 60 * 60 * 1000;

export type CreatedToken = {
  id: string;
  prefix: string;
  name: string;
  created_at: string;
  expires_at: string | null;
  /** The full secret, shown once. */
  token: string;
};

export const createToken = withAction(
  "createToken",
  createTokenSchema,
  async (input): Promise<CreatedToken> => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    const generated = generateApiToken();
    const expiresAt = input.expiresInDays
      ? new Date(Date.now() + input.expiresInDays * DAY_MS).toISOString()
      : null;
    // Never select("*"): token_hash has no SELECT grant (§5.0, 42501).
    const { data, error } = await supabase
      .from("api_tokens")
      .insert({
        organization_id: input.orgId,
        name: input.name,
        prefix: generated.prefix,
        token_hash: byteaHex(generated.hash),
        expires_at: expiresAt,
      })
      .select("id, prefix, name, created_at, expires_at")
      .single();
    if (error) throw toAppError(error);
    return { ...data, token: generated.token };
  },
);

export const renameToken = withAction(
  "renameToken",
  renameTokenSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("api_tokens")
      .update({ name: input.name })
      .eq("organization_id", input.orgId)
      .eq("id", input.tokenId)
      .select("id");
    if (error) throw toAppError(error);
    if (!data || data.length === 0) throw new AppError("not_found");
    return { renamed: true };
  },
);

/** TOK-3: revocation is an update; the next MCP request gets 401. */
export const revokeToken = withAction(
  "revokeToken",
  tokenRefSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("api_tokens")
      .update({ revoked_at: new Date().toISOString() })
      .eq("organization_id", input.orgId)
      .eq("id", input.tokenId)
      .is("revoked_at", null)
      .select("id");
    if (error) throw toAppError(error);
    if (!data || data.length === 0) throw new AppError("not_found");
    return { revoked: true };
  },
);
