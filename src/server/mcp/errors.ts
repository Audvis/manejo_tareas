import "server-only";
import { randomUUID } from "node:crypto";
import type { RequestHandlerExtra } from "@modelcontextprotocol/sdk/shared/protocol.js";
import type {
  CallToolResult,
  ServerNotification,
  ServerRequest,
} from "@modelcontextprotocol/sdk/types.js";
import { createTranslator } from "next-intl";
import type { AppErrorCode } from "@/lib/domain/codes";
import { AppError, isUnexpected } from "@/server/db/errors";
import { scopedDb, type ScopedDb } from "@/server/db/scoped";
import { log } from "@/server/log";
import en from "../../../messages/en.json";
import type { McpAuthExtra } from "./auth";

// design §7.3 (MCP-3, MCP-6, AC 31): semantic failures are tool results with
// isError and an English message built from the same error code the UI
// uses; unexpected exceptions become internal_error with a request id.

export type ToolCtx = {
  db: ScopedDb;
  orgId: string;
  actorId: string;
  actorKind: "api_token";
  tokenName: string;
  requestId: string;
};

/** A semantic tool failure with optional machine-readable details. */
export class ToolError extends Error {
  readonly code: AppErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: AppErrorCode, details?: Record<string, unknown>) {
    super(code);
    this.name = "ToolError";
    this.code = code;
    this.details = details;
  }
}

const t = createTranslator({ locale: "en", messages: en, namespace: "errors" });

function messageFor(code: AppErrorCode): string {
  return t.has(code) ? t(code) : code;
}

export function errorResult(
  code: AppErrorCode,
  details?: Record<string, unknown>,
): CallToolResult {
  const error = {
    code,
    message: messageFor(code),
    ...(details ? { details } : {}),
  };
  return {
    isError: true,
    content: [{ type: "text", text: JSON.stringify({ error }) }],
  };
}

/** structuredContent plus a text mirror for clients without structured support. */
export function okResult(data: Record<string, unknown>): CallToolResult {
  return {
    structuredContent: data,
    content: [{ type: "text", text: JSON.stringify(data) }],
  };
}

type Extra = RequestHandlerExtra<ServerRequest, ServerNotification>;

export function withToolErrors<A>(
  name: string,
  handler: (args: A, ctx: ToolCtx) => Promise<Record<string, unknown>>,
): (args: A, extra: Extra) => Promise<CallToolResult> {
  return async (args, extra) => {
    const requestId = randomUUID();
    const started = Date.now();
    const auth = extra.authInfo?.extra as McpAuthExtra | undefined;
    if (!auth?.orgId || !auth.tokenId) return errorResult("forbidden");
    const ctx: ToolCtx = {
      db: scopedDb(auth.orgId),
      orgId: auth.orgId,
      actorId: auth.tokenId,
      actorKind: "api_token",
      tokenName: auth.tokenName,
      requestId,
    };
    const fields = { requestId, orgId: auth.orgId, tool: name };
    try {
      const data = await handler(args, ctx);
      log.info("mcp.tool", {
        ...fields,
        outcome: "ok",
        durationMs: Date.now() - started,
      });
      return okResult(data);
    } catch (err) {
      const durationMs = Date.now() - started;
      if (err instanceof ToolError) {
        log.info("mcp.tool", { ...fields, outcome: err.code, durationMs });
        return errorResult(err.code, err.details);
      }
      if (err instanceof AppError && !isUnexpected(err)) {
        log.info("mcp.tool", { ...fields, outcome: err.code, durationMs });
        return errorResult(err.code);
      }
      log.error("mcp.tool", {
        ...fields,
        outcome: "internal_error",
        durationMs,
        error: err instanceof AppError ? err.cause : err,
      });
      return errorResult("internal_error", { requestId });
    }
  };
}
