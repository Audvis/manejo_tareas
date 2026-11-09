import { createHmac, timingSafeEqual } from "node:crypto";

// design §8.7 (SEN-2): Sentry signs the raw body with the internal
// integration's client secret: hex(HMAC_SHA256(secret, rawBody)) in
// `sentry-hook-signature`. `sentry-hook-timestamp` is not signed, so it is
// not checked (replays are absorbed by the delivery keys).

export type SentryVerifyResult =
  | { ok: true }
  | {
      ok: false;
      reason: "missing_secret" | "missing_header" | "signature_mismatch";
    };

export function signSentryBody(secret: string, rawBody: Buffer | string) {
  return createHmac("sha256", secret).update(rawBody).digest("hex");
}

export function verifySentrySignature(input: {
  secret: string | null | undefined;
  signature: string | null | undefined;
  rawBody: Buffer;
}): SentryVerifyResult {
  if (!input.secret) return { ok: false, reason: "missing_secret" };
  if (!input.signature) return { ok: false, reason: "missing_header" };
  const expected = Buffer.from(signSentryBody(input.secret, input.rawBody));
  const given = Buffer.from(input.signature.trim());
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return { ok: false, reason: "signature_mismatch" };
  }
  return { ok: true };
}
