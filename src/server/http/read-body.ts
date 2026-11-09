import "server-only";

// design §7.1 / §8.1 step 2 (SEC-9): read a request body into memory without
// ever holding more than `maxBytes`. Content-Length is checked first; chunked
// bodies are aborted as soon as the limit is crossed.

export type ReadBodyResult =
  { ok: true; body: Buffer } | { ok: false; status: 413; bytes: number };

export async function readBodyLimited(
  req: Request,
  maxBytes: number,
): Promise<ReadBodyResult> {
  const declared = Number(req.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, status: 413, bytes: declared };
  }
  if (!req.body) return { ok: true, body: Buffer.alloc(0) };

  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return { ok: false, status: 413, bytes: total };
    }
    chunks.push(value);
  }
  return { ok: true, body: Buffer.concat(chunks, total) };
}
