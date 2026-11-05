import type { NextRequest } from "next/server";
import { isLocale, routing } from "@/i18n/routing";
import { isSafeNext } from "@/lib/domain/safe-next";

/** The locale for redirects from auth email links (cookie, else default). */
export function requestLocale(request: NextRequest): string {
  const cookie = request.cookies.get("NEXT_LOCALE")?.value;
  return isLocale(cookie) ? cookie : routing.defaultLocale;
}

/**
 * `next` from an email link. Supabase templates pass `{{ .RedirectTo }}`,
 * which is an absolute URL, so a same-origin absolute URL is reduced to its
 * path before the open-redirect check.
 */
export function nextPath(request: NextRequest, appUrl: string): string | null {
  const raw = request.nextUrl.searchParams.get("next");
  if (!raw) return null;
  let candidate = raw;
  if (/^https?:\/\//i.test(raw)) {
    try {
      const url = new URL(raw);
      const allowed = new Set([new URL(appUrl).origin, request.nextUrl.origin]);
      if (!allowed.has(url.origin)) return null;
      candidate = `${url.pathname}${url.search}`;
    } catch {
      return null;
    }
  }
  if (!isSafeNext(candidate) || candidate === "/") return null;
  return candidate;
}
