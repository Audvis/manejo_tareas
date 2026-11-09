// design §8.11 (ING-11): mask credentials in normalized request data. Raw
// payloads stay untouched; error_events.request never holds these values.

export const MASKED_VALUE = "[masked]";

const SENSITIVE_NAMES = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "x-auth-token",
  "x-csrf-token",
  "x-amz-security-token",
]);
const SENSITIVE_PATTERN = /token|secret|password|session/i;
/** Query parameters also cover the common `api_key` / `apikey` spellings. */
const SENSITIVE_QUERY = /token|secret|password|session|api[-_]?key|auth/i;

export function isSensitiveHeader(name: string): boolean {
  return (
    SENSITIVE_NAMES.has(name.trim().toLowerCase()) ||
    SENSITIVE_PATTERN.test(name)
  );
}

function isSensitiveQuery(name: string): boolean {
  return isSensitiveHeader(name) || SENSITIVE_QUERY.test(name);
}

type HeaderInput =
  Record<string, unknown> | [unknown, unknown][] | unknown[] | null | undefined;

/** Object or `[name, value][]` → masked object (duplicate names joined). */
export function maskHeaders(headers: HeaderInput): Record<string, string> {
  const out: Record<string, string> = {};
  const add = (name: unknown, value: unknown) => {
    if (typeof name !== "string" || name === "") return;
    const text =
      typeof value === "string"
        ? value
        : value === null || value === undefined
          ? ""
          : String(value);
    const masked = isSensitiveHeader(name) ? MASKED_VALUE : text;
    out[name] = name in out ? `${out[name]}, ${masked}` : masked;
  };
  if (Array.isArray(headers)) {
    for (const pair of headers) {
      if (Array.isArray(pair) && pair.length >= 2) add(pair[0], pair[1]);
    }
  } else if (headers && typeof headers === "object") {
    for (const [name, value] of Object.entries(headers)) add(name, value);
  }
  return out;
}

/**
 * Masks sensitive query parameters. Keeps the input shape: a query string,
 * a `[k, v][]` list (Sentry), or an object.
 */
export function maskQuery(query: unknown): unknown {
  if (typeof query === "string") {
    const leading = query.startsWith("?") ? "?" : "";
    const params = new URLSearchParams(leading ? query.slice(1) : query);
    const parts: string[] = [];
    for (const [name, value] of params) {
      parts.push(
        `${encodeURIComponent(name)}=${isSensitiveQuery(name) ? MASKED_VALUE : encodeURIComponent(value)}`,
      );
    }
    return leading + parts.join("&");
  }
  if (Array.isArray(query)) {
    return query.map((pair) =>
      Array.isArray(pair) && typeof pair[0] === "string"
        ? [pair[0], isSensitiveQuery(pair[0]) ? MASKED_VALUE : pair[1]]
        : pair,
    );
  }
  if (query && typeof query === "object") {
    return Object.fromEntries(
      Object.entries(query).map(([name, value]) => [
        name,
        isSensitiveQuery(name) ? MASKED_VALUE : value,
      ]),
    );
  }
  return query;
}

/** Masks the query part of a URL string; other parts are unchanged. */
export function maskUrl(url: string): string {
  const index = url.indexOf("?");
  if (index === -1) return url;
  const hashIndex = url.indexOf("#", index);
  const query = url.slice(index + 1, hashIndex === -1 ? undefined : hashIndex);
  const hash = hashIndex === -1 ? "" : url.slice(hashIndex);
  return `${url.slice(0, index)}?${maskQuery(query) as string}${hash}`;
}
