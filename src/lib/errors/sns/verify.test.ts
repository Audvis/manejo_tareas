import { sign } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { generate } from "selfsigned";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SnsEnvelopeSchema, type SnsEnvelope } from "./schemas";
import { canonicalString, clearSnsCertCache, verifySnsMessage } from "./verify";

const dir = resolve(import.meta.dirname, "../../../../fixtures/sns");
const fixture = (name: string): SnsEnvelope =>
  SnsEnvelopeSchema.parse(
    JSON.parse(readFileSync(resolve(dir, `${name}.json`), "utf8")),
  );

const topic = "arn:aws:sns:us-east-1:123456789012:demo-alarms";
let valid: { cert: string; key: string };
let expired: { cert: string; key: string };

beforeAll(async () => {
  const now = Date.now();
  const v = await generate(
    [{ name: "commonName", value: "sns.amazonaws.com" }],
    {
      keySize: 2048,
      algorithm: "sha256",
      notBeforeDate: new Date(now - 86_400_000),
      notAfterDate: new Date(now + 365 * 86_400_000),
    },
  );
  const e = await generate(
    [{ name: "commonName", value: "sns.amazonaws.com" }],
    {
      keySize: 2048,
      algorithm: "sha256",
      notBeforeDate: new Date(now - 10 * 86_400_000),
      notAfterDate: new Date(now - 86_400_000),
    },
  );
  valid = { cert: v.cert, key: v.private };
  expired = { cert: e.cert, key: e.private };
}, 60_000);

beforeEach(() => clearSnsCertCache());

function signed(
  envelope: SnsEnvelope,
  key: string,
  version: "1" | "2" = envelope.SignatureVersion as "1" | "2",
): SnsEnvelope {
  const withVersion = { ...envelope, SignatureVersion: version } as SnsEnvelope;
  const algorithm = version === "1" ? "RSA-SHA1" : "RSA-SHA256";
  const signature = sign(
    algorithm,
    Buffer.from(canonicalString(withVersion)),
    key,
  );
  return { ...withVersion, Signature: signature.toString("base64") };
}

function deps(pem: string) {
  return { fetchCert: vi.fn(async () => pem) };
}

describe("verifySnsMessage (§8.8, AC 44)", () => {
  it("accepts a valid SignatureVersion 1 (SHA1) notification", async () => {
    const d = deps(valid.cert);
    const env = signed(fixture("alarm_notification_alarm"), valid.key, "1");
    expect(await verifySnsMessage(env, [topic], d)).toEqual({ ok: true });
    expect(d.fetchCert).toHaveBeenCalledWith(env.SigningCertURL);
  });

  it("accepts a valid SignatureVersion 2 (SHA256) notification without Subject", async () => {
    const base = fixture("plain_notification");
    delete (base as { Subject?: string }).Subject;
    const env = signed(base, valid.key, "2");
    expect(canonicalString(env)).not.toContain("Subject");
    expect(await verifySnsMessage(env, [], deps(valid.cert))).toEqual({
      ok: true,
    });
  });

  it("accepts a signed SubscriptionConfirmation (SubscribeURL and Token signed)", async () => {
    const env = signed(fixture("subscription_confirmation"), valid.key, "1");
    expect(canonicalString(env)).toContain(
      "SubscribeURL\nhttps://sns.us-east-1",
    );
    expect(await verifySnsMessage(env, [topic], deps(valid.cert))).toEqual({
      ok: true,
    });
  });

  it("rejects a tampered Message", async () => {
    const env = signed(fixture("alarm_notification_alarm"), valid.key, "2");
    const tampered = { ...env, Message: env.Message.replace("ALARM", "OK") };
    expect(await verifySnsMessage(tampered, [topic], deps(valid.cert))).toEqual(
      {
        ok: false,
        reason: "signature_mismatch",
      },
    );
  });

  it("rejects a bad cert host without fetching anything (AC 42)", async () => {
    const d = deps(valid.cert);
    const env = signed(
      {
        ...fixture("alarm_notification_alarm"),
        SigningCertURL: "https://sns.us-east-1.amazonaws.com.evil.com/cert.pem",
      },
      valid.key,
    );
    expect(await verifySnsMessage(env, [topic], d)).toEqual({
      ok: false,
      reason: "cert_url_invalid",
    });
    expect(d.fetchCert).not.toHaveBeenCalled();
  });

  it("rejects an unsupported SignatureVersion", async () => {
    const env = {
      ...fixture("alarm_notification_alarm"),
      SignatureVersion: "3",
    };
    const d = deps(valid.cert);
    expect(await verifySnsMessage(env, [topic], d)).toEqual({
      ok: false,
      reason: "unsupported_version",
    });
    expect(d.fetchCert).not.toHaveBeenCalled();
  });

  it("rejects an expired certificate", async () => {
    const env = signed(fixture("alarm_notification_alarm"), expired.key, "1");
    expect(await verifySnsMessage(env, [topic], deps(expired.cert))).toEqual({
      ok: false,
      reason: "cert_expired",
    });
  });

  it("rejects topics outside allowedTopicArns and unparsable certificates", async () => {
    const env = signed(fixture("alarm_notification_alarm"), valid.key, "1");
    expect(
      await verifySnsMessage(
        env,
        ["arn:aws:sns:us-east-1:123456789012:other"],
        deps(valid.cert),
      ),
    ).toEqual({ ok: false, reason: "topic_not_allowed" });
    expect(await verifySnsMessage(env, [topic], deps("not a pem"))).toEqual({
      ok: false,
      reason: "cert_invalid",
    });
  });

  it("caches certificates by URL", async () => {
    const d = deps(valid.cert);
    const env = signed(fixture("alarm_notification_alarm"), valid.key, "1");
    await verifySnsMessage(env, [topic], d);
    await verifySnsMessage(env, [topic], d);
    expect(d.fetchCert).toHaveBeenCalledTimes(1);
  });
});

describe("SnsEnvelopeSchema", () => {
  it("rejects a SubscriptionConfirmation without SubscribeURL or Token", () => {
    const base = JSON.parse(
      readFileSync(resolve(dir, "subscription_confirmation.json"), "utf8"),
    );
    const { SubscribeURL: _u, ...noUrl } = base;
    const { Token: _t, ...noToken } = base;
    void _u;
    void _t;
    expect(SnsEnvelopeSchema.safeParse(noUrl).success).toBe(false);
    expect(SnsEnvelopeSchema.safeParse(noToken).success).toBe(false);
  });

  it("rejects an unknown Type and accepts a Notification without Subject", () => {
    const base = JSON.parse(
      readFileSync(resolve(dir, "plain_notification.json"), "utf8"),
    );
    expect(
      SnsEnvelopeSchema.safeParse({ ...base, Type: "Other" }).success,
    ).toBe(false);
    const { Subject: _s, ...noSubject } = base;
    void _s;
    expect(SnsEnvelopeSchema.safeParse(noSubject).success).toBe(true);
  });
});
