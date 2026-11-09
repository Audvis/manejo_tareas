// design §4.7: Postgres text and jsonb reject U+0000. Every string written to
// error_events (and to tickets/comments through the apply RPC) passes through
// stripNul, deeply, so a payload stored as raw_text because of a NUL never
// fails again at normalization.

const NUL = String.fromCharCode(0);

export function stripNul<T>(value: T): T {
  return strip(value) as T;
}

function strip(value: unknown): unknown {
  if (typeof value === "string") return value.replaceAll(NUL, "");
  if (Array.isArray(value)) return value.map(strip);
  if (value instanceof Date) return value;
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, inner] of Object.entries(value)) {
      out[key.replaceAll(NUL, "")] = strip(inner);
    }
    return out;
  }
  return value;
}
