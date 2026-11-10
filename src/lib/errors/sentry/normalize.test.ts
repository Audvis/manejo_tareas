import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { MASKED_VALUE } from "../mask";
import { stripNul } from "../sanitize";
import { sentryDeliveryKey } from "./delivery-key";
import { normalizeSentry, normalizeSentryEvent } from "./normalize";

const dir = resolve(import.meta.dirname, "../../../../fixtures/sentry");
const raw = (name: string) => readFileSync(resolve(dir, `${name}.json`));
const json = (name: string) => JSON.parse(raw(name).toString("utf8"));

const options = {
  sentryBaseUrl: "https://sentry.io",
  sentryOrgSlug: "demo-co",
  enrichmentEnabled: false,
};

describe("normalizeSentry", () => {
  it("event_alert: full context with masked headers (AC 38)", () => {
    const result = normalizeSentry("event_alert", json("event_alert"), options);
    expect(result.kind).toBe("occurrences");
    if (result.kind !== "occurrences") return;
    const e = result.events[0]!;
    expect(e).toMatchObject({
      source: "sentry",
      fingerprint: "sentry:4621849263",
      externalId: "4621849263",
      sourceEventId: "a1b2c3d4e5f60718293a4b5c6d7e8f90",
      title: "TypeError: Cannot read properties of undefined (reading 'id')",
      errorType: "TypeError",
      message: "Cannot read properties of undefined (reading 'id')",
      level: "error",
      environment: "production",
      release: "web@2.14.0",
      platform: "node",
      serverName: "web-7d9f8c6b5-x2k4p",
      sourceUrl:
        "https://demo-co.sentry.io/issues/4621849263/events/a1b2c3d4e5f60718293a4b5c6d7e8f90/",
    });
    expect(e.occurredAt.toISOString()).toBe("2026-10-28T14:03:12.418Z");
    // innermost first, in-app frames kept with context
    expect(e.stackFrames.map((f) => f.function)).toEqual([
      "createOrder",
      "createOrderHandler",
      "Layer.handle [as handle_request]",
      "process.processTicksAndRejections",
    ]);
    expect(e.stackFrames[0]).toMatchObject({
      in_app: true,
      lineno: 88,
      context_line: "  const customerId = cart.customer.id;",
    });
    expect(e.stackRaw).toContain(
      "at createOrder (src/server/orders/service.ts:88:31)",
    );
    expect(e.breadcrumbs).toHaveLength(3);
    expect(e.breadcrumbs[2]!.message).toBe("cart 8f1d without customer");
    // Epoch seconds become ISO 8601, which the panel can format.
    expect(e.breadcrumbs[0]!.timestamp).toBe("2026-10-28T14:03:10.102Z");
    expect(e.tags).toMatchObject({
      environment: "production",
      runtime: "node v22.11.0",
      transaction: "POST /api/orders",
    });
    expect(e.contexts).toHaveProperty(
      "trace.trace_id",
      "3f2a9b8c7d6e4f10a1b2c3d4e5f60718",
    );
    expect(e.request!.headers!.Authorization).toBe(MASKED_VALUE);
    expect(e.request!.headers!.Cookie).toBe(MASKED_VALUE);
    expect(e.request!.headers!.Accept).toBe("application/json");
    expect(e.request!.method).toBe("POST");
    expect(e.request!.query).toEqual([["source", "checkout"]]);
    expect(e.user).toEqual({
      id: "usr_4821",
      email: "maria.lopez@example.com",
      username: "mlopez",
      ip_address: "203.0.113.24",
    });
    expect(e.extra).toMatchObject({
      cartItems: 3,
      culprit: "POST /api/orders",
    });
    expect(JSON.stringify(e)).not.toContain("demo-token-not-real");
  });

  it("issue_created: partial occurrence, enrichment pending only when configured", () => {
    const plain = normalizeSentry("issue", json("issue_created"), options);
    expect(plain.kind).toBe("occurrences");
    if (plain.kind !== "occurrences") return;
    expect(plain.events[0]).toMatchObject({
      fingerprint: "sentry:4630012345",
      title: "RangeError: Invalid time value",
      errorType: "RangeError",
      message: "Invalid time value",
      level: "error",
      stackFrames: [],
      sourceUrl: "https://demo-co.sentry.io/issues/4630012345/",
    });
    expect(plain.events[0]!.enrichmentStatus).toBeUndefined();
    const enriched = normalizeSentry("issue", json("issue_created"), {
      ...options,
      enrichmentEnabled: true,
    });
    expect(
      enriched.kind === "occurrences" && enriched.events[0]!.enrichmentStatus,
    ).toBe("pending");
  });

  it("issue_resolved / issue_unresolved: signals on the issue fingerprint (AC 40)", () => {
    const resolved = normalizeSentry("issue", json("issue_resolved"), options);
    expect(resolved).toMatchObject({
      kind: "signal",
      signal: "resolved",
      fingerprint: "sentry:4621849263",
      details: { source: "Sentry", actor: "Ana Martínez" },
    });
    expect(
      normalizeSentry("issue", json("issue_unresolved"), options),
    ).toMatchObject({
      kind: "signal",
      signal: "unresolved",
    });
  });

  it("installation and unknown resources are ignored (AC 41)", () => {
    expect(
      normalizeSentry("installation", json("installation"), options),
    ).toEqual({
      kind: "ignored",
      reason: "resource:installation",
    });
    expect(normalizeSentry("metric_alert", {}, options)).toEqual({
      kind: "ignored",
      reason: "resource:metric_alert",
    });
  });

  it("event_latest (enrichment response) normalizes with tags as {key,value}", () => {
    const e = normalizeSentryEvent(json("event_latest"), options);
    expect(e.fingerprint).toBe("sentry:4630012345");
    expect(e.stackFrames[0]!.function).toBe("formatDeliveryDate");
    expect(e.tags.browser).toBe("Chrome 130.0");
    expect(e.request!.headers!.Cookie).toBe(MASKED_VALUE);
    expect(e.request!.query).toBe(
      `step=delivery&session_token=${MASKED_VALUE}`,
    );
    expect(e.sourceUrl).toBe(
      "https://sentry.io/organizations/demo-co/issues/4630012345/",
    );
  });

  it("stripNul removes U+0000 from strings, arrays, keys and values", () => {
    const nul = String.fromCharCode(0);
    expect(
      stripNul({ [`a${nul}`]: [`x${nul}y`, { b: `${nul}z` }], n: 1 }),
    ).toEqual({
      a: ["xy", { b: "z" }],
      n: 1,
    });
  });
});

describe("sentryDeliveryKey (§8.7)", () => {
  it("event_alert → event:<event_id>", () => {
    expect(
      sentryDeliveryKey("event_alert", json("event_alert"), raw("event_alert")),
    ).toBe("event:a1b2c3d4e5f60718293a4b5c6d7e8f90");
  });

  it("issue.created with an event id dedups against the event_alert", () => {
    const body = json("issue_created");
    body.data.issue.lastEvent = { id: "a1b2c3d4e5f60718293a4b5c6d7e8f90" };
    expect(
      sentryDeliveryKey("issue", body, Buffer.from(JSON.stringify(body))),
    ).toBe("event:a1b2c3d4e5f60718293a4b5c6d7e8f90");
  });

  it("issue.created without an event id → issue:created:<id>", () => {
    expect(
      sentryDeliveryKey("issue", json("issue_created"), raw("issue_created")),
    ).toBe("issue:created:4630012345");
  });

  it("other issue actions include a body hash; unknown resources hash the body", () => {
    expect(
      sentryDeliveryKey("issue", json("issue_resolved"), raw("issue_resolved")),
    ).toMatch(/^issue:resolved:4621849263:[0-9a-f]{16}$/);
    expect(
      sentryDeliveryKey(
        "installation",
        json("installation"),
        raw("installation"),
      ),
    ).toMatch(/^body:[0-9a-f]{64}$/);
  });
});
