import { describe, expect, it } from "vitest";
import { isPublicAddress } from "@/lib/net/public-address";
import { SentryConfigSchema } from "./integration-config";
import { checkSentryBaseUrl, parseSentryHostList } from "./sentry-url";

const prod = { extraHosts: [], allowLocalhost: false };
const dev = { extraHosts: [], allowLocalhost: true };
const selfHosted = {
  extraHosts: parseSentryHostList(
    "sentry.acme.example, errors.acme.example:9000",
  ),
  allowLocalhost: false,
};

describe("checkSentryBaseUrl", () => {
  it.each([
    "https://sentry.io",
    "https://sentry.io/",
    "https://us.sentry.io",
    "https://de.sentry.io/",
    "https://SENTRY.IO",
  ])("accepts %s by default", (value) => {
    expect(checkSentryBaseUrl(value, prod)).toMatchObject({ ok: true });
  });

  it("returns the bare origin", () => {
    expect(checkSentryBaseUrl("https://us.sentry.io/", prod)).toEqual({
      ok: true,
      origin: "https://us.sentry.io",
      local: false,
    });
  });

  it.each([
    ["https://example.com", "host_not_allowed"],
    ["https://sentry.io.evil.example", "host_not_allowed"],
    ["https://evilsentry.io", "host_not_allowed"],
    ["https://sentry.io:8443", "host_not_allowed"],
    ["https://169.254.169.254", "host_not_allowed"],
    ["https://10.0.0.5", "host_not_allowed"],
    ["http://sentry.io", "protocol"],
    ["ftp://sentry.io", "protocol"],
    ["https://sentry.io/api", "path"],
    ["https://sentry.io//", "path"],
    ["https://sentry.io/?", "query_or_fragment"],
    ["https://sentry.io#", "query_or_fragment"],
    ["https://sentry.io/?x=1", "query_or_fragment"],
    ["https://sentry.io\\@evil.example", "query_or_fragment"],
    ["https://user:pw@sentry.io", "userinfo"],
    ["https://evil.example@sentry.io", "userinfo"],
    ["not a url", "invalid_url"],
  ])("rejects %s (%s)", (value, reason) => {
    expect(checkSentryBaseUrl(value, prod)).toEqual({ ok: false, reason });
  });

  it("rejects localhost in production and accepts it in development", () => {
    for (const value of [
      "http://localhost:9000",
      "http://127.0.0.1:8080",
      "https://localhost",
      "http://[::1]:9000",
    ]) {
      expect(checkSentryBaseUrl(value, prod)).toEqual({
        ok: false,
        reason: "host_not_allowed",
      });
      expect(checkSentryBaseUrl(value, dev)).toMatchObject({
        ok: true,
        local: true,
      });
    }
  });

  it("still rejects a fragment on localhost in development", () => {
    expect(
      checkSentryBaseUrl("http://127.0.0.1:8080/internal/config#", dev),
    ).toEqual({ ok: false, reason: "query_or_fragment" });
  });

  it("accepts operator-listed self-hosted hosts, port included", () => {
    expect(
      checkSentryBaseUrl("https://sentry.acme.example", selfHosted),
    ).toMatchObject({ ok: true });
    expect(
      checkSentryBaseUrl("https://errors.acme.example:9000/", selfHosted),
    ).toMatchObject({ ok: true, origin: "https://errors.acme.example:9000" });
    expect(
      checkSentryBaseUrl("https://errors.acme.example", selfHosted),
    ).toEqual({ ok: false, reason: "host_not_allowed" });
    expect(
      checkSentryBaseUrl("https://other.acme.example", selfHosted),
    ).toEqual({ ok: false, reason: "host_not_allowed" });
    expect(
      checkSentryBaseUrl("http://sentry.acme.example", selfHosted),
    ).toEqual({ ok: false, reason: "protocol" });
  });
});

describe("parseSentryHostList", () => {
  it("normalizes comma and space separated entries", () => {
    expect(
      parseSentryHostList(" A.example ,b.example:9000  c.example."),
    ).toEqual(["a.example", "b.example:9000", "c.example"]);
    expect(parseSentryHostList("")).toEqual([]);
    expect(parseSentryHostList(undefined)).toEqual([]);
  });
});

describe("SentryConfigSchema.sentryBaseUrl", () => {
  const field = SentryConfigSchema.shape.sentryBaseUrl;
  it("rejects query, fragment, path and userinfo", () => {
    for (const value of [
      "https://sentry.io/#",
      "https://sentry.io/?",
      "https://sentry.io/api/0",
      "https://u:p@sentry.io",
      "http://example.com",
    ]) {
      expect(field.safeParse(value).success).toBe(false);
    }
  });
  it("accepts bare origins", () => {
    expect(field.safeParse("https://sentry.io").success).toBe(true);
    expect(field.safeParse("http://localhost:9000").success).toBe(true);
  });
});

describe("isPublicAddress", () => {
  it.each([
    "127.0.0.1",
    "10.1.2.3",
    "172.16.0.1",
    "172.31.255.255",
    "192.168.1.1",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "224.0.0.1",
    "::1",
    "::",
    "fc00::1",
    "fd12:3456::1",
    "fe80::1",
    "::ffff:127.0.0.1",
    "::ffff:10.0.0.1",
    "0:0:0:0:0:ffff:7f00:1",
    "not-an-ip",
  ])("blocks %s", (address) => {
    expect(isPublicAddress(address)).toBe(false);
  });

  it.each(["35.186.247.156", "8.8.8.8", "172.32.0.1", "2600:1f18::1"])(
    "allows %s",
    (address) => {
      expect(isPublicAddress(address)).toBe(true);
    },
  );
});
