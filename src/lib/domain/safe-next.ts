// design §12 `next` redirect param: a same-origin relative path only
// (open-redirect guard). Shared by the proxy, the login action, and the auth
// email route handlers.

const MAX_NEXT_LENGTH = 512;

export function isSafeNext(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (value.length === 0 || value.length > MAX_NEXT_LENGTH) return false;
  if (!value.startsWith("/")) return false;
  if (value.startsWith("//") || value.startsWith("/\\")) return false;
  // No scheme, no control characters, no backslashes anywhere.
  if (/[\\\u0000-\u001f]/.test(value)) return false;
  if (/^\/[a-z][a-z0-9+.-]*:/i.test(value)) return false;
  return true;
}

/**
 * Returns `next` re-prefixed with `locale` when it is safe, else the locale
 * root. A `next` that already carries a locale prefix gets it replaced, so the
 * user lands in their profile language.
 */
export function resolveNext(
  next: unknown,
  locale: string,
  locales: readonly string[],
): string {
  if (!isSafeNext(next)) return `/${locale}`;
  const segments = next.split("/");
  const first = segments[1]?.split(/[?#]/)[0] ?? "";
  if (locales.includes(first)) {
    segments[1] = locale + segments[1]!.slice(first.length);
    return segments.join("/");
  }
  return `/${locale}${next === "/" ? "" : next}`;
}
