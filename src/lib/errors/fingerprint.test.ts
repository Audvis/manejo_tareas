import { describe, expect, it } from "vitest";
import {
  computeFingerprint,
  normalizeFrame,
  normalizeMessage,
  stripBuildHash,
} from "./fingerprint";
import { parseTextLog } from "./stack-parse";

describe("normalizeMessage (§8.6 rules 1–11)", () => {
  it.each([
    [
      "user 3f6a9c1e-2b4d-4e8f-a1c3-5d7e9f0a2b4c missing",
      "user <uuid> missing",
    ],
    ["at 2026-10-30T10:12:01.123Z failed", "at <ts> failed"],
    ["at 2026-10-30 10:12:01,123+02:00 failed", "at <ts> failed"],
    ["Oct 30 10:12:01 host sshd failed", "<ts> host sshd failed"],
    ["30/Oct/2026:10:12:01 +0000 GET", "<ts> GET"],
    ["mail to ana.m+x@example.com bounced", "mail to <email> bounced"],
    [
      "GET https://api.example.com/v1/orders/81723?token=abc#frag failed",
      "GET https://api.example.com/v1/orders/<n> failed",
    ],
    ["connect ECONNREFUSED 10.0.4.21:5432", "connect ECONNREFUSED <ip>"],
    ["peer 2001:db8:85a3::8a2e:370:7334 reset", "peer <ip> reset"],
    ["trace Root=1-5759e988-bd862e3fe1be46a994272793", "trace <trace>"],
    ["segfault at 0x7ffd5e8a1c20", "segfault at <addr>"],
    ["commit 9f3e2d1c0b9a4877 broke it", "commit <hex> broke it"],
    ["key 'items' not found in \"cart\"", "key <str> not found in <str>"],
    ["took 812 ms and 3.5 retries", "took <n> ms and <n> retries"],
    ["  many   spaces\n\tand lines ", "many spaces and lines"],
  ])("%s", (input, expected) => {
    expect(normalizeMessage(input)).toBe(expected);
  });

  it("only looks at the first 2,000 chars and returns at most 500", () => {
    expect(normalizeMessage("a".repeat(5000))).toHaveLength(500);
    expect(normalizeMessage(`${"b ".repeat(1000)}UNIQUE`)).not.toContain(
      "UNIQUE",
    );
  });
});

describe("normalizeFrame", () => {
  it("ignores line/column numbers and bundle hashes", () => {
    const a = normalizeFrame({
      filename: "/app/.next/static/chunks/page-9a8b7c6d5e4f.js",
      function: "render",
      lineno: 1,
      colno: 200,
    });
    const b = normalizeFrame({
      filename: "C:\\app\\.next\\static\\chunks\\page-0123abcd4567.js?v=2",
      function: "render",
      lineno: 9,
      colno: 3,
    });
    expect(a).toBe("page.js:render");
    expect(b).toBe(a);
  });

  it("prefers the module and uses ? without a function", () => {
    expect(
      normalizeFrame({ module: "server.orders:service", filename: "x.js" }),
    ).toBe("server.orders:service:?");
    expect(stripBuildHash("main.3f8a1b2c9d0e.js")).toBe("main.js");
  });
});

describe("computeFingerprint (AC 46)", () => {
  const lineA =
    "2026-10-30T10:12:01.123Z\t3f6a9c1e-2b4d-4e8f-a1c3-5d7e9f0a2b4c\tERROR\tTypeError: order 81723 failed for 10.0.0.1 at 2026-10-30T10:12:01Z\n    at computeInvoice (/var/task/src/billing/invoice.js:42:17)";
  const lineB =
    "2026-10-30T11:40:09.004Z\t9b2e7d4a-1c3f-4a5b-8d6e-0f2a4c6e8a1b\tERROR\tTypeError: order 90211 failed for 192.168.7.20 at 2026-10-31T08:00:00Z\n    at computeInvoice (/var/task/src/billing/invoice.js:57:3)";

  function fp(text: string, scope = "/aws/lambda/billing") {
    const parsed = parseTextLog(text);
    return computeFingerprint({
      source: "logs",
      scope,
      errorType: parsed.errorType,
      message: parsed.message,
      frames: parsed.frames,
    });
  }

  it("two Node log lines differing only in uuid/number/timestamp/IP share a fingerprint", () => {
    expect(fp(lineA)).toBe(fp(lineB));
    expect(fp(lineA)).toMatch(/^logs:[0-9a-f]{64}$/);
  });

  it("different error types or scopes give different fingerprints", () => {
    expect(fp(lineA)).not.toBe(fp(lineA.replace("TypeError", "RangeError")));
    expect(fp(lineA)).not.toBe(fp(lineA, "/aws/lambda/other"));
  });

  it("uses at most 5 frames, in-app first", () => {
    const frames = Array.from({ length: 8 }, (_, i) => ({
      function: `f${i}`,
      filename: `f${i}.js`,
      in_app: i !== 1,
    }));
    const base = { source: "gen", scope: "", message: "x" };
    const withSixth = computeFingerprint({ ...base, frames });
    const changedLibraryFrame = frames.map((f, i) =>
      i === 1 ? { ...f, function: "other" } : f,
    );
    const changedSeventh = frames.map((f, i) =>
      i === 7 ? { ...f, function: "other" } : f,
    );
    expect(computeFingerprint({ ...base, frames: changedLibraryFrame })).toBe(
      withSixth,
    );
    expect(computeFingerprint({ ...base, frames: changedSeventh })).toBe(
      withSixth,
    );
  });
});
