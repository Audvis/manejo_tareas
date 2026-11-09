import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { signSentryBody, verifySentrySignature } from "./verify";

const secret = "local-sentry-client-secret-demo-0001";
const raw = readFileSync(
  resolve(import.meta.dirname, "../../../../fixtures/sentry/event_alert.json"),
);

describe("verifySentrySignature (§8.7, SEN-2)", () => {
  it("accepts the hex HMAC-SHA256 of the raw body", () => {
    const signature = signSentryBody(secret, raw);
    expect(signature).toMatch(/^[0-9a-f]{64}$/);
    expect(verifySentrySignature({ secret, signature, rawBody: raw })).toEqual({
      ok: true,
    });
  });

  it("rejects a tampered body", () => {
    const signature = signSentryBody(secret, raw);
    const tampered = Buffer.concat([raw, Buffer.from(" ")]);
    expect(
      verifySentrySignature({ secret, signature, rawBody: tampered }).ok,
    ).toBe(false);
  });

  it("rejects a wrong secret", () => {
    const signature = signSentryBody("another-secret", raw);
    expect(verifySentrySignature({ secret, signature, rawBody: raw })).toEqual({
      ok: false,
      reason: "signature_mismatch",
    });
  });

  it("rejects a missing header or secret", () => {
    expect(
      verifySentrySignature({ secret, signature: null, rawBody: raw }),
    ).toEqual({
      ok: false,
      reason: "missing_header",
    });
    expect(
      verifySentrySignature({ secret: null, signature: "x", rawBody: raw }),
    ).toEqual({ ok: false, reason: "missing_secret" });
  });

  it("rejects a length mismatch without throwing", () => {
    const signature = signSentryBody(secret, raw).slice(0, 40);
    expect(verifySentrySignature({ secret, signature, rawBody: raw })).toEqual({
      ok: false,
      reason: "signature_mismatch",
    });
  });

  it("does not look at sentry-hook-timestamp (an old timestamp is fine)", () => {
    // The verifier takes no timestamp at all: Sentry does not sign it.
    const signature = signSentryBody(secret, raw);
    expect(verifySentrySignature({ secret, signature, rawBody: raw }).ok).toBe(
      true,
    );
  });
});
