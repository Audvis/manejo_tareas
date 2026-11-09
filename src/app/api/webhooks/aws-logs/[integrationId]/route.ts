import { logsAdapter } from "@/server/ingestion/adapters/logs";
import { handleWebhook } from "@/server/ingestion/pipeline";

// design §8.9: batches from the aws/log-forwarder Lambda (HMAC signed).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(
  req: Request,
  ctx: { params: Promise<{ integrationId: string }> },
) {
  const { integrationId } = await ctx.params;
  return handleWebhook(req, integrationId, logsAdapter);
}
