import { createMcpHandler, withMcpAuth } from "mcp-handler";
import { env } from "@/server/env";
import { verifyApiToken } from "@/server/mcp/auth";
import { withBodyLimit } from "@/server/mcp/body-limit";
import { MCP_SERVER_INFO, registerTools } from "@/server/mcp/server";

// design §7.1 (MCP-1): Streamable HTTP, stateless (no SSE, no Redis), per-org
// Bearer tokens (§7.2), body limit applied before auth (SEC-9).

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const handler = createMcpHandler(
  registerTools,
  { serverInfo: MCP_SERVER_INFO },
  { basePath: "/api", disableSse: true, maxDuration: 60, verboseLogs: false },
);
const authed = withMcpAuth(handler, verifyApiToken, { required: true });
const limited = withBodyLimit(authed, env.MCP_MAX_BODY_BYTES); // default 1 MiB

export { limited as DELETE, limited as GET, limited as POST };
