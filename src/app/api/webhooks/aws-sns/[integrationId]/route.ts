import { snsAdapter } from "@/server/ingestion/adapters/sns";
import { handleWebhook } from "@/server/ingestion/pipeline";

// design §8.8: AWS SNS (CloudWatch Alarms) HTTPS subscription endpoint.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(
  req: Request,
  ctx: { params: Promise<{ integrationId: string }> },
) {
  const { integrationId } = await ctx.params;
  return handleWebhook(req, integrationId, snsAdapter);
}
