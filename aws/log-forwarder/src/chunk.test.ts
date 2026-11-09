import { describe, expect, it } from "vitest";
// The app side is imported only by tests, to prove both ends agree.
import { verifySignedRequest } from "../../../src/lib/crypto/hmac";
import { LogsBatchSchema } from "../../../src/lib/errors/logs/schemas";
import {
  chunkEvents,
  MAX_MESSAGE_BYTES,
  TRUNCATED_SUFFIX,
  truncateUtf8,
} from "./chunk";
import type { GroupedEvent } from "./group";
import { signBody } from "./sign";

const base = {
  owner: "123456789012",
  region: "us-east-1",
  logGroup: "/aws/lambda/billing-api",
  logStream: "2026/10/30/[$LATEST]abc",
  subscriptionFilters: ["manejo-tareas-errors"],
};

const small = (i: number): GroupedEvent => ({
  id: `id-${i}`,
  timestamp: 1_793_355_121_000 + i,
  message: `ERROR line ${i}`,
  groupedIds: [`id-${i}`],
});

describe("chunkEvents", () => {
  it("1,200 small events → 3 chunks of at most 500 events", () => {
    const chunks = chunkEvents(
      base,
      Array.from({ length: 1200 }, (_, i) => small(i)),
    );
    expect(chunks).toHaveLength(3);
    expect(chunks.map((c) => c.body.events.length)).toEqual([500, 500, 200]);
    expect(chunks.map((c) => c.chunkIndex)).toEqual([0, 1, 2]);
    expect(new Set(chunks.map((c) => c.body.batchId)).size).toBe(3);
    for (const chunk of chunks) {
      expect(LogsBatchSchema.safeParse(chunk.body).success).toBe(true);
    }
  });

  it("respects maxBytes", () => {
    const big = Array.from({ length: 40 }, (_, i) => ({
      ...small(i),
      message: "x".repeat(60_000),
    }));
    const chunks = chunkEvents(base, big, {
      maxBytes: 900_000,
      maxEvents: 500,
    });
    expect(chunks.length).toBeGreaterThan(1);
    for (const chunk of chunks) {
      expect(Buffer.byteLength(JSON.stringify(chunk.body))).toBeLessThanOrEqual(
        900_000,
      );
      expect(LogsBatchSchema.safeParse(chunk.body).success).toBe(true);
    }
    expect(chunks.flatMap((c) => c.body.events)).toHaveLength(40);
  });

  it("batch ids are stable for the same input (Lambda retries dedup)", () => {
    const events = [small(1), small(2)];
    expect(chunkEvents(base, events)[0]!.body.batchId).toBe(
      chunkEvents(base, events)[0]!.body.batchId,
    );
  });

  it("truncates a 100 KB multi-byte message to ≤ 65,536 bytes on a code point", () => {
    const message = "añ€😀".repeat(10_000); // 1 + 2 + 3 + 4 bytes per repeat = 100 KB
    expect(Buffer.byteLength(message)).toBe(100_000);
    const out = truncateUtf8(message);
    expect(Buffer.byteLength(out)).toBeLessThanOrEqual(MAX_MESSAGE_BYTES);
    expect(out.endsWith(TRUNCATED_SUFFIX)).toBe(true);
    expect(out).not.toContain("\uFFFD");
    expect(Buffer.from(out, "utf8").toString("utf8")).toBe(out);
    const [chunk] = chunkEvents(base, [{ ...small(0), message }]);
    expect(LogsBatchSchema.safeParse(chunk!.body).success).toBe(true);
  });

  it("caps groupedIds at 1,000", () => {
    const ids = Array.from({ length: 1500 }, (_, i) => `g-${i}`);
    const [chunk] = chunkEvents(base, [{ ...small(0), groupedIds: ids }]);
    expect(chunk!.body.events[0]!.groupedIds).toHaveLength(1000);
  });
});

describe("signBody", () => {
  it("produces headers the app's verifySignedRequest accepts", () => {
    const [chunk] = chunkEvents(base, [small(1)]);
    const body = JSON.stringify(chunk!.body);
    const now = new Date("2026-10-30T12:00:00Z");
    const headers = signBody(
      "local-logs-signing-secret-demo-0003",
      body,
      now.getTime() / 1000,
      chunk!.body.batchId,
    );
    expect(headers["x-webhook-id"]).toBe(chunk!.body.batchId);
    expect(
      verifySignedRequest({
        secret: "local-logs-signing-secret-demo-0003",
        timestamp: headers["x-webhook-timestamp"],
        signature: headers["x-webhook-signature"],
        rawBody: Buffer.from(body),
        now,
      }),
    ).toEqual({ ok: true });
  });
});
