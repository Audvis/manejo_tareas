import "server-only";
import type { AuthInfo } from "@modelcontextprotocol/sdk/server/auth/types.js";
import { after } from "next/server";
import { API_TOKEN_REGEX, hashApiToken } from "@/lib/crypto/tokens";
import { adminBootstrap } from "@/server/db/bootstrap";
import { log } from "@/server/log";

// design §7.2 (MCP-2, TOK-3): every failure returns undefined, so missing,
// malformed, unknown, revoked and expired tokens all get the same 401 body
// from withMcpAuth. Nothing is cached: revocation applies on the next call.

export type McpAuthExtra = {
  orgId: string;
  tokenId: string;
  tokenName: string;
};

export async function verifyApiToken(
  _req: Request,
  bearer?: string,
): Promise<AuthInfo | undefined> {
  if (!bearer || !API_TOKEN_REGEX.test(bearer)) return undefined;
  const token = await adminBootstrap.findApiTokenByHash(hashApiToken(bearer));
  if (!token || token.revokedAt) return undefined;
  if (token.expiresAt && Date.parse(token.expiresAt) <= Date.now()) {
    return undefined;
  }

  // MCP-7: last_used_at, throttled in SQL, after the response is sent.
  after(async () => {
    try {
      await adminBootstrap.touchApiToken(token.id);
    } catch (error) {
      log.warn("mcp.touch_token_failed", {
        orgId: token.organizationId,
        tokenPrefix: bearer.slice(3, 11),
        error,
      });
    }
  });

  const extra: McpAuthExtra = {
    orgId: token.organizationId,
    tokenId: token.id,
    tokenName: token.name,
  };
  return {
    token: "<redacted>",
    clientId: token.id,
    scopes: ["org:member"],
    extra,
  };
}
