import { verifySignedRequest, type SignatureCheck } from "@/lib/crypto/hmac";

// design §8.10 (GEN-2): same headers and HMAC scheme as the logs forwarder.

export function verifyGenericWebhook(input: {
  secret: string | null | undefined;
  headers: Headers;
  rawBody: Buffer;
  now?: Date;
}): SignatureCheck {
  return verifySignedRequest({
    secret: input.secret,
    timestamp: input.headers.get("x-webhook-timestamp"),
    signature: input.headers.get("x-webhook-signature"),
    rawBody: input.rawBody,
    now: input.now,
  });
}
