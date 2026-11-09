import { genericAdapter } from "@/server/ingestion/adapters/generic";
import { handleWebhook } from "@/server/ingestion/pipeline";

// design §8.10: the documented generic signed webhook.
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(
  req: Request,
  ctx: { params: Promise<{ integrationId: string }> },
) {
  const { integrationId } = await ctx.params;
  return handleWebhook(req, integrationId, genericAdapter);
}
