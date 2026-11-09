import { describe, expect, it } from "vitest";
import { computeSignature, signRequest, verifySignedRequest } from "./hmac";

const secret = "local-generic-signing-secret-demo-0004";
const body = Buffer.from('{"eventId":"e1","message":"boom"}');
const now = new Date("2026-10-30T12:00:00Z");
const nowSec = Math.floor(now.getTime() / 1000);

function check(timestamp: string | null, signature: string | null, s = secret) {
  return verifySignedRequest({
    secret: s,
    timestamp,
    signature,
    rawBody: body,
    now,
  });
}

describe("verifySignedRequest (§8.9, AC 47)", () => {
  it("accepts a valid v1 signature", () => {
    const { timestamp, signature } = signRequest(secret, body, nowSec);
    expect(signature).toMatch(/^v1=[0-9a-f]{64}$/);
    expect(check(timestamp, signature)).toEqual({ ok: true });
    expect(
      check(timestamp, signature.toUpperCase().replace("V1=", "v1=")),
    ).toEqual({
      ok: true,
    });
  });

  it("rejects a bad signature, a tampered body and a wrong secret", () => {
    const { timestamp, signature } = signRequest(secret, body, nowSec);
    expect(check(timestamp, `v1=${"0".repeat(64)}`)).toEqual({
      ok: false,
      reason: "signature_mismatch",
    });
    expect(
      verifySignedRequest({
        secret,
        timestamp,
        signature,
        rawBody: Buffer.from(`${body.toString()} `),
        now,
      }).ok,
    ).toBe(false);
    expect(check(timestamp, signature, "other-secret").ok).toBe(false);
  });

  it("rejects stale timestamps (> 300 s old)", () => {
    const old = String(nowSec - 301);
    const sig = `v1=${computeSignature(secret, old, body)}`;
    expect(check(old, sig)).toEqual({ ok: false, reason: "stale_timestamp" });
    const edge = String(nowSec - 300);
    expect(check(edge, `v1=${computeSignature(secret, edge, body)}`).ok).toBe(
      true,
    );
  });

  it("rejects future skew beyond the tolerance", () => {
    const future = String(nowSec + 301);
    const sig = `v1=${computeSignature(secret, future, body)}`;
    expect(check(future, sig)).toEqual({
      ok: false,
      reason: "stale_timestamp",
    });
  });

  it("rejects malformed or missing headers", () => {
    const { timestamp, signature } = signRequest(secret, body, nowSec);
    expect(check(null, signature)).toEqual({
      ok: false,
      reason: "missing_header",
    });
    expect(check(timestamp, null)).toEqual({
      ok: false,
      reason: "missing_header",
    });
    expect(check("12.5", signature)).toEqual({
      ok: false,
      reason: "invalid_timestamp",
    });
    expect(check(timestamp, signature.slice(3))).toEqual({
      ok: false,
      reason: "malformed_signature",
    });
    expect(check(timestamp, "v2=abc")).toEqual({
      ok: false,
      reason: "malformed_signature",
    });
    expect(check(timestamp, signature, "")).toEqual({
      ok: false,
      reason: "missing_secret",
    });
  });
});
