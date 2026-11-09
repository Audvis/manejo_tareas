import "server-only";
import { readIntegrationConfig } from "@/lib/errors/integration-config";
import { validateSnsUrl } from "@/lib/errors/sns/cert-url";
import { normalizeSns } from "@/lib/errors/sns/normalize-alarm";
import { SnsEnvelopeSchema } from "@/lib/errors/sns/schemas";
import { verifySnsMessage } from "@/lib/errors/sns/verify";
import { devFlag, env } from "@/server/env";
import type { Adapter } from "./types";

// design §8.8 (CWA): POST /api/webhooks/aws-sns/[integrationId]. SNS posts
// text/plain JSON; the envelope is parsed (side-effect free) to verify it.

const CERT_MAX_BYTES = 16 * 1024;
const SUBSCRIBE_TIMEOUT_MS = 3000;

async function readCapped(res: Response, max: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      throw new Error("certificate too large");
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total).toString("utf8");
}

export async function fetchSnsCert(url: string): Promise<string> {
  const res = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(3000),
  });
  if (!res.ok) throw new Error(`certificate HTTP ${res.status}`);
  return readCapped(res, CERT_MAX_BYTES);
}

function parseEnvelope(raw: Buffer) {
  try {
    return SnsEnvelopeSchema.safeParse(JSON.parse(raw.toString("utf8")));
  } catch {
    return null;
  }
}

export const snsAdapter: Adapter = {
  type: "cloudwatch_sns",
  maxBodyBytes: () => env.WEBHOOK_MAX_BODY_BYTES_SNS,
  async verify(raw, _headers, integration) {
    const envelope = parseEnvelope(raw);
    if (!envelope) return { ok: false, reason: "invalid_json" };
    if (!envelope.success) return { ok: false, reason: "invalid_envelope" };
    const config = readIntegrationConfig(
      "cloudwatch_sns",
      integration.config,
    );
    return verifySnsMessage(envelope.data, config.allowedTopicArns, {
      fetchCert: fetchSnsCert,
      skipSignature: devFlag(env.SNS_SIGNATURE_BYPASS),
    });
  },
  deliveryKey(parsed) {
    const id = (parsed as { MessageId?: unknown } | null)?.MessageId;
    return typeof id === "string" && id !== ""
      ? { key: `sns:${id}` }
      : undefined;
  },
  isControlMessage(parsed) {
    const type = (parsed as { Type?: unknown } | null)?.Type;
    return (
      type === "SubscriptionConfirmation" || type === "UnsubscribeConfirmation"
    );
  },
  normalize(parsed, ctx) {
    const config = readIntegrationConfig(
      "cloudwatch_sns",
      ctx.integration.config,
    );
    return normalizeSns(SnsEnvelopeSchema.parse(parsed), {
      ticketInsufficientData: config.ticketInsufficientData,
    });
  },
};

export type SubscriptionOutcome =
  | { status: "processed"; reason: "subscription_confirmed" }
  | { status: "failed"; error: string };

/** §8.3 step 3: validate SubscribeURL, then GET it (3 s, no redirects). */
export async function confirmSnsSubscription(
  input: { subscribeUrl: string; topicArn: string },
  deps: { fetch: typeof fetch } = { fetch: (...a) => fetch(...a) },
): Promise<SubscriptionOutcome> {
  const url = validateSnsUrl(input.subscribeUrl, input.topicArn);
  if (!url) return { status: "failed", error: "subscribe_url_invalid:host" };
  try {
    const res = await deps.fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(SUBSCRIBE_TIMEOUT_MS),
    });
    await res.body?.cancel().catch(() => undefined);
    if (res.ok) return { status: "processed", reason: "subscription_confirmed" };
    return { status: "failed", error: `subscribe_failed:${res.status}` };
  } catch (err) {
    const timeout =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    return {
      status: "failed",
      error: `subscribe_failed:${timeout ? "timeout" : "network"}`,
    };
  }
}
