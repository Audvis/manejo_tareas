import "server-only";
import { readIntegrationConfig } from "@/lib/errors/integration-config";
import { sentryDeliveryKey } from "@/lib/errors/sentry/delivery-key";
import { normalizeSentry } from "@/lib/errors/sentry/normalize";
import { verifySentrySignature } from "@/lib/errors/sentry/verify";
import { env } from "@/server/env";
import type { Adapter } from "./types";

// design §8.7 (SEN): POST /api/webhooks/sentry/[integrationId].

export const sentryAdapter: Adapter = {
  type: "sentry",
  maxBodyBytes: () => env.WEBHOOK_MAX_BODY_BYTES_SENTRY,
  async verify(raw, headers, integration) {
    return verifySentrySignature({
      secret: integration.signing_secret,
      signature: headers.get("sentry-hook-signature"),
      rawBody: raw,
    });
  },
  deliveryKey(parsed, headers, raw) {
    return {
      key: sentryDeliveryKey(headers.get("sentry-hook-resource"), parsed, raw),
    };
  },
  isControlMessage: () => false,
  normalize(parsed, ctx) {
    const config = readIntegrationConfig("sentry", ctx.integration.config);
    return normalizeSentry(ctx.headers["sentry-hook-resource"], parsed, {
      sentryBaseUrl: config.sentryBaseUrl,
      sentryOrgSlug: config.sentryOrgSlug,
      enrichmentEnabled: Boolean(
        config.sentryOrgSlug && ctx.integration.api_token,
      ),
    });
  },
};
