import "server-only";
import { normalizeGeneric } from "@/lib/errors/generic/normalize";
import {
  GenericBodySchema,
  summarizeIssues,
} from "@/lib/errors/generic/schemas";
import { verifyGenericWebhook } from "@/lib/errors/generic/verify";
import { devFlag, env } from "@/server/env";
import { IngestError, type Adapter } from "./types";

// design §8.10 (GEN): POST /api/webhooks/generic/[integrationId].

export const genericAdapter: Adapter = {
  type: "generic_webhook",
  maxBodyBytes: () => env.WEBHOOK_MAX_BODY_BYTES_GENERIC,
  async verify(raw, headers, integration) {
    return verifyGenericWebhook({
      secret: integration.signing_secret,
      headers,
      rawBody: raw,
    });
  },
  deliveryKey(parsed) {
    const body = GenericBodySchema.safeParse(parsed);
    if (!body.success) return { schemaError: summarizeIssues(body.error) };
    return { key: `gen:${body.data.eventId}` };
  },
  isControlMessage: () => false,
  normalize(parsed, ctx) {
    const body = GenericBodySchema.safeParse(parsed);
    if (!body.success) {
      throw new IngestError("schema_invalid", summarizeIssues(body.error));
    }
    // §15 step 9 / AC 36: dev-only fault injection to prove raw storage + retry.
    if (
      devFlag(env.INGEST_FAULT_INJECTION) &&
      body.data.tags?.fault === "inject"
    ) {
      throw new Error("fault injection: tags.fault = inject");
    }
    return normalizeGeneric(body.data, ctx.now);
  },
};
