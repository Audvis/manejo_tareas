import { createHash } from "node:crypto";
import type { GroupedEvent } from "./group";

// design §9 / §8.9: greedy packing into bodies the app accepts: at most
// `maxEvents` events (the app's schema cap) and `maxBytes` of JSON (under the
// app's 1 MiB limit). Messages are capped at 65,536 UTF-8 bytes.

export const MAX_MESSAGE_BYTES = 65_536;
export const TRUNCATED_SUFFIX = "…[truncated]";

export type BatchBase = {
  owner: string;
  region: string;
  logGroup: string;
  logStream: string;
  subscriptionFilters: string[];
};

export type LogsBody = BatchBase & {
  version: 1;
  batchId: string;
  events: GroupedEvent[];
};

export type Chunk = { chunkIndex: number; body: LogsBody };

/** Truncates to `maxBytes` UTF-8 bytes (suffix included) on a code point boundary. */
export function truncateUtf8(
  message: string,
  maxBytes = MAX_MESSAGE_BYTES,
): string {
  if (Buffer.byteLength(message, "utf8") <= maxBytes) return message;
  const budget = maxBytes - Buffer.byteLength(TRUNCATED_SUFFIX, "utf8");
  let bytes = 0;
  let out = "";
  for (const char of message) {
    const size = Buffer.byteLength(char, "utf8");
    if (bytes + size > budget) break;
    bytes += size;
    out += char;
  }
  return out + TRUNCATED_SUFFIX;
}

export function batchId(
  base: BatchBase,
  firstRawId: string,
  lastRawId: string,
  chunkIndex: number,
): string {
  return createHash("sha256")
    .update(
      `${base.logGroup}${base.logStream}${firstRawId}${lastRawId}${chunkIndex}`,
    )
    .digest("hex");
}

function makeBody(
  base: BatchBase,
  events: GroupedEvent[],
  chunkIndex: number,
): LogsBody {
  const first = events[0]!;
  const lastEvent = events[events.length - 1]!;
  const lastRaw =
    lastEvent.groupedIds[lastEvent.groupedIds.length - 1] ?? lastEvent.id;
  return {
    version: 1,
    batchId: batchId(
      base,
      first.groupedIds[0] ?? first.id,
      lastRaw,
      chunkIndex,
    ),
    ...base,
    events,
  };
}

export function chunkEvents(
  base: BatchBase,
  groups: GroupedEvent[],
  options: { maxBytes: number; maxEvents: number } = {
    maxBytes: 900_000,
    maxEvents: 500,
  },
): Chunk[] {
  const events = groups.map((g) => ({
    ...g,
    message: truncateUtf8(g.message),
    groupedIds: g.groupedIds.slice(0, 1000),
  }));
  // Size of a body with an empty events array (the batch id has a fixed length).
  const overhead = Buffer.byteLength(
    JSON.stringify({
      version: 1,
      batchId: "0".repeat(64),
      ...base,
      events: [],
    }),
    "utf8",
  );
  const chunks: Chunk[] = [];
  let current: GroupedEvent[] = [];
  let size = overhead;
  const flush = () => {
    chunks.push({
      chunkIndex: chunks.length,
      body: makeBody(base, current, chunks.length),
    });
    current = [];
    size = overhead;
  };
  for (const event of events) {
    const eventBytes = Buffer.byteLength(JSON.stringify(event), "utf8");
    const separator = current.length > 0 ? 1 : 0;
    const tooMany = current.length + 1 > options.maxEvents;
    const tooBig = size + separator + eventBytes > options.maxBytes;
    if (current.length > 0 && (tooMany || tooBig)) flush();
    size += (current.length > 0 ? 1 : 0) + eventBytes;
    current.push(event);
  }
  if (current.length > 0) flush();
  return chunks;
}
