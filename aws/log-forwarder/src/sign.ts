import { createHmac } from "node:crypto";

// design §8.9: same scheme as the app's verifySignedRequest.
//   X-Webhook-Timestamp: <unix seconds>
//   X-Webhook-Signature: v1=<hex HMAC_SHA256(secret, timestamp + "." + body)>

export function signBody(
  secret: string,
  body: string,
  nowSec: number = Math.floor(Date.now() / 1000),
  batchId?: string,
): Record<string, string> {
  const timestamp = String(nowSec);
  const signature = createHmac("sha256", secret)
    .update(`${timestamp}.${body}`)
    .digest("hex");
  return {
    "content-type": "application/json",
    "x-webhook-timestamp": timestamp,
    "x-webhook-signature": `v1=${signature}`,
    ...(batchId ? { "x-webhook-id": batchId } : {}),
  };
}
