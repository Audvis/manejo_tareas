import { createHmac, timingSafeEqual } from "node:crypto";

// design §8.9 / §8.10 (GEN-2, AC 47): the timestamped HMAC scheme shared by
// the CloudWatch Logs forwarder and the generic webhook.
//   X-Webhook-Timestamp: <unix seconds>
//   X-Webhook-Signature: v1=<hex HMAC_SHA256(secret, timestamp + "." + rawBody)>

export const DEFAULT_TOLERANCE_SEC = 300;

export type SignatureFailure =
  | "missing_secret"
  | "missing_header"
  | "invalid_timestamp"
  | "stale_timestamp"
  | "malformed_signature"
  | "signature_mismatch";

export type SignatureCheck =
  { ok: true } | { ok: false; reason: SignatureFailure };

export function computeSignature(
  secret: string,
  timestamp: string,
  rawBody: Buffer | string,
): string {
  const body = typeof rawBody === "string" ? Buffer.from(rawBody) : rawBody;
  return createHmac("sha256", secret)
    .update(`${timestamp}.`)
    .update(body)
    .digest("hex");
}

/** Header values for a body signed at `nowSec`. */
export function signRequest(
  secret: string,
  rawBody: Buffer | string,
  nowSec: number = Math.floor(Date.now() / 1000),
): { timestamp: string; signature: string } {
  const timestamp = String(nowSec);
  return {
    timestamp,
    signature: `v1=${computeSignature(secret, timestamp, rawBody)}`,
  };
}

export function verifySignedRequest(input: {
  secret: string | null | undefined;
  timestamp: string | null | undefined;
  signature: string | null | undefined;
  rawBody: Buffer | string;
  now?: Date;
  toleranceSec?: number;
}): SignatureCheck {
  const tolerance = input.toleranceSec ?? DEFAULT_TOLERANCE_SEC;
  if (!input.secret) return { ok: false, reason: "missing_secret" };
  if (!input.timestamp || !input.signature) {
    return { ok: false, reason: "missing_header" };
  }
  if (!/^\d{1,12}$/.test(input.timestamp)) {
    return { ok: false, reason: "invalid_timestamp" };
  }
  const nowSec = Math.floor((input.now ?? new Date()).getTime() / 1000);
  if (Math.abs(nowSec - Number(input.timestamp)) > tolerance) {
    return { ok: false, reason: "stale_timestamp" };
  }
  const match = /^v1=([0-9a-f]{64})$/i.exec(input.signature.trim());
  if (!match) return { ok: false, reason: "malformed_signature" };
  const expected = Buffer.from(
    computeSignature(input.secret, input.timestamp, input.rawBody),
    "hex",
  );
  const given = Buffer.from(match[1]!.toLowerCase(), "hex");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { ok: false, reason: "signature_mismatch" };
  }
  return { ok: true };
}
