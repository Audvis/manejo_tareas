import { createHash, timingSafeEqual } from "node:crypto";

// Constant-time comparison for secrets (CRON_SECRET, signatures). Both sides
// are hashed first so inputs of different lengths take the same time and
// never throw.

function digest(value: string | Buffer): Buffer {
  return createHash("sha256")
    .update(typeof value === "string" ? Buffer.from(value, "utf8") : value)
    .digest();
}

export function safeEqual(a: string | Buffer, b: string | Buffer): boolean {
  const lengthsMatch = Buffer.byteLength(a) === Buffer.byteLength(b);
  return timingSafeEqual(digest(a), digest(b)) && lengthsMatch;
}
