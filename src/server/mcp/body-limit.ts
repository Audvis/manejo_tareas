import "server-only";
import { randomUUID } from "node:crypto";
import { readBodyLimited } from "@/server/http/read-body";
import { log } from "@/server/log";

// design §7.1 SEC-9: applied before auth, so an unauthenticated caller can
// never make the server buffer more than `maxBytes`.

const TOO_LARGE = {
  jsonrpc: "2.0",
  error: { code: -32600, message: "Request body too large" },
  id: null,
} as const;

type Handler = (req: Request) => Response | Promise<Response>;

export function withBodyLimit(handler: Handler, maxBytes: number): Handler {
  return async (req) => {
    if (req.method === "GET" || req.method === "DELETE") return handler(req);
    const result = await readBodyLimited(req, maxBytes);
    if (!result.ok) {
      log.warn("mcp.body_too_large", {
        requestId: randomUUID(),
        bytes: result.bytes,
      });
      return Response.json(TOO_LARGE, {
        status: 413,
        headers: { connection: "close" },
      });
    }
    return handler(
      new Request(req.url, {
        method: req.method,
        headers: req.headers,
        body: new Uint8Array(result.body),
      }),
    );
  };
}
