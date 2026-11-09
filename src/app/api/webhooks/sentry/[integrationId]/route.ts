import { sentryAdapter } from "@/server/ingestion/adapters/sentry";
import { handleWebhook } from "@/server/ingestion/pipeline";

// design §8.7: Sentry internal integration webhooks (5 s inline budget plus
// the 8 s enrichment fetch in after()).
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function POST(
  req: Request,
  ctx: { params: Promise<{ integrationId: string }> },
) {
  const { integrationId } = await ctx.params;
  return handleWebhook(req, integrationId, sentryAdapter);
}
