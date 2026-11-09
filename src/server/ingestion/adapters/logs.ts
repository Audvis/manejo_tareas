import "server-only";
import { verifySignedRequest } from "@/lib/crypto/hmac";
import { summarizeIssues } from "@/lib/errors/generic/schemas";
import { readIntegrationConfig } from "@/lib/errors/integration-config";
import { normalizeLogsBatch } from "@/lib/errors/logs/normalize";
import { LogsBatchSchema } from "@/lib/errors/logs/schemas";
import { env } from "@/server/env";
import { IngestError, type Adapter } from "./types";

// design §8.9 (CWL): POST /api/webhooks/aws-logs/[integrationId], called by
// the aws/log-forwarder Lambda.

export const logsAdapter: Adapter = {
  type: "cloudwatch_logs",
  maxBodyBytes: () => env.WEBHOOK_MAX_BODY_BYTES_LOGS,
  async verify(raw, headers, integration) {
    return verifySignedRequest({
      secret: integration.signing_secret,
      timestamp: headers.get("x-webhook-timestamp"),
      signature: headers.get("x-webhook-signature"),
      rawBody: raw,
    });
  },
  deliveryKey(parsed) {
    const batch = LogsBatchSchema.safeParse(parsed);
    if (!batch.success) return { schemaError: summarizeIssues(batch.error) };
    return { key: `logs:${batch.data.batchId}` };
  },
  isControlMessage: () => false,
  normalize(parsed, ctx) {
    const batch = LogsBatchSchema.safeParse(parsed);
    if (!batch.success) {
      throw new IngestError("schema_invalid", summarizeIssues(batch.error));
    }
    const config = readIntegrationConfig(
      "cloudwatch_logs",
      ctx.integration.config,
    );
    return normalizeLogsBatch(batch.data, { minLevel: config.minLevel });
  },
};
