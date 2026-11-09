import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { safeEqual } from "@/lib/crypto/timing-safe";
import { env } from "@/server/env";
import { runProcessPending } from "@/server/ingestion/cron";
import { log } from "@/server/log";

// design §8.1: the cron safety net. Vercel Cron sends GET with
// `Authorization: Bearer $CRON_SECRET`; `npm run cron:process-pending` POSTs.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function handler(req: Request): Promise<NextResponse> {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!safeEqual(token, env.CRON_SECRET)) {
    const requestId = randomUUID();
    log.warn("cron.unauthorized", { requestId });
    return NextResponse.json(
      { error: "unauthorized" },
      { status: 401, headers: { "x-request-id": requestId } },
    );
  }
  const summary = await runProcessPending();
  return NextResponse.json(summary, {
    headers: { "x-request-id": summary.requestId },
  });
}

export { handler as GET, handler as POST };
