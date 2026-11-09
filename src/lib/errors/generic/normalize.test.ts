import { describe, expect, it } from "vitest";
import fault from "../../../../fixtures/generic/fault.json";
import full from "../../../../fixtures/generic/full.json";
import minimal from "../../../../fixtures/generic/minimal.json";
import { MASKED_VALUE } from "../mask";
import { normalizeGeneric } from "./normalize";
import { GenericBodySchema } from "./schemas";

const receivedAt = new Date("2026-10-30T12:00:00Z");

function normalize(body: unknown) {
  const result = normalizeGeneric(GenericBodySchema.parse(body), receivedAt);
  if (result.kind !== "occurrences") throw new Error("expected occurrences");
  return result.events[0]!;
}

describe("normalizeGeneric (§8.10)", () => {
  it("minimal payload: defaults and a computed fingerprint (AC 49)", () => {
    const e = normalize(minimal);
    expect(e).toMatchObject({
      source: "webhook",
      sourceEventId: "evt-minimal-0001",
      level: "error",
      title: minimal.message,
      stackFrames: [],
    });
    expect(e.occurredAt).toEqual(receivedAt);
    expect(e.fingerprint).toMatch(/^gen:[0-9a-f]{64}$/);
    // a resend with another eventId and other numbers is the same error
    const again = normalize({
      ...minimal,
      eventId: "evt-minimal-0002",
      message: minimal.message.replace("81723", "90211"),
    });
    expect(again.fingerprint).toBe(e.fingerprint);
  });

  it("full payload: every field, parsed stack, masked request", () => {
    const e = normalize(full);
    expect(e).toMatchObject({
      title: "Fallo al sincronizar inventario con el ERP",
      level: "fatal",
      environment: "production",
      release: "inventory-sync@1.8.3",
      service: "inventory-sync",
      errorType: "ErpSyncError",
      tags: { warehouse: "MAD-2", team: "logistica" },
      user: { id: "svc-inventory", username: "inventory-bot" },
      extra: { attempt: 3, upstreamStatus: 502 },
      sourceUrl: "https://grafana.demo.local/d/inventory-sync?from=now-1h",
    });
    expect(e.occurredAt.toISOString()).toBe("2026-10-30T12:30:00.000Z");
    expect(e.stackFrames[0]!.function).toBe("syncWarehouse");
    expect(e.request!.headers).toEqual({
      Accept: "application/json",
      Authorization: MASKED_VALUE,
      "X-Api-Key": MASKED_VALUE,
    });
    expect(e.request!.url).toBe(
      `https://erp.demo.local/api/v3/stock?batch=8812&api_key=${MASKED_VALUE}`,
    );
    expect(e.request!.query).toEqual({ batch: "8812", api_key: MASKED_VALUE });
    expect(JSON.stringify(e)).not.toContain("not-a-real-key");
  });

  it("a client fingerprint wins over the computed one", () => {
    const a = normalize({ ...minimal, fingerprint: "invoice-pdf" });
    const b = normalize({ ...full, fingerprint: "invoice-pdf" });
    expect(a.fingerprint).toBe(b.fingerprint);
    expect(a.fingerprint).toMatch(/^gen:[0-9a-f]{64}$/);
  });

  it("fault fixture carries tags.fault = inject", () => {
    expect(normalize(fault).tags.fault).toBe("inject");
  });

  it("the body schema is strict and requires eventId and message", () => {
    expect(
      GenericBodySchema.safeParse({ ...minimal, mesage: "typo" }).success,
    ).toBe(false);
    expect(GenericBodySchema.safeParse({ message: "x" }).success).toBe(false);
    expect(GenericBodySchema.safeParse({ eventId: "x" }).success).toBe(false);
    expect(
      GenericBodySchema.safeParse({ ...minimal, url: "http://x.test" }).success,
    ).toBe(false);
    expect(
      GenericBodySchema.safeParse({ ...minimal, timestamp: 1793361600000 })
        .success,
    ).toBe(true);
  });
});
