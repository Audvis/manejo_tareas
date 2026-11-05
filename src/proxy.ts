import createMiddleware from "next-intl/middleware";
import { NextResponse, type NextRequest } from "next/server";
import { isSafeNext } from "@/lib/domain/safe-next";
import { updateSession } from "@/lib/supabase/proxy";
import { isLocale, routing } from "@/i18n/routing";

// design §2.5: locale cookie redirect, next-intl, Supabase session refresh,
// auth gate, and NEXT_LOCALE persistence, in that order.

const handleI18nRouting = createMiddleware(routing);

const LOCALE_COOKIE = "NEXT_LOCALE";
const ONE_YEAR = 60 * 60 * 24 * 365;

/** Paths under /[locale] reachable without a session (route groups have no URL segment). */
const PUBLIC_PATHS = [
  "/login",
  "/signup",
  "/forgot-password",
  "/reset-password",
];

function isPublicPath(rest: string): boolean {
  if (rest.startsWith("/invite/")) return true;
  return PUBLIC_PATHS.some((p) => rest === p || rest.startsWith(`${p}/`));
}

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const firstSegment = pathname.split("/")[1] ?? "";

  // Step 2: next-intl ignores NEXT_LOCALE when localeDetection is false.
  const cookieLocale = request.cookies.get(LOCALE_COOKIE)?.value;
  if (!isLocale(firstSegment) && isLocale(cookieLocale)) {
    const target = `/${cookieLocale}${pathname === "/" ? "" : pathname}${search}`;
    return NextResponse.redirect(new URL(target, request.url), 307);
  }

  // Step 3: unprefixed paths are redirected to /es by next-intl.
  const response = handleI18nRouting(request);
  if (!isLocale(firstSegment) || response.headers.has("location")) {
    return response;
  }
  const locale = firstSegment;

  // Step 4: refresh the Supabase session onto the next-intl response.
  const { user } = await updateSession(request, response);

  // Step 5: auth gate with a validated `next`.
  const rest = pathname.slice(locale.length + 1);
  if (!user && !isPublicPath(rest)) {
    const loginUrl = new URL(`/${locale}/login`, request.url);
    const original = `${pathname}${search}`;
    if (rest !== "" && rest !== "/" && isSafeNext(original)) {
      loginUrl.searchParams.set("next", original);
    }
    const redirect = NextResponse.redirect(loginUrl, 307);
    for (const cookie of response.cookies.getAll()) {
      redirect.cookies.set(cookie);
    }
    setLocaleCookie(request, redirect, locale);
    return redirect;
  }

  // Step 6: remember the last locale used.
  setLocaleCookie(request, response, locale);
  return response;
}

function setLocaleCookie(
  request: NextRequest,
  response: NextResponse,
  locale: string,
) {
  if (request.cookies.get(LOCALE_COOKIE)?.value === locale) return;
  response.cookies.set(LOCALE_COOKIE, locale, {
    path: "/",
    maxAge: ONE_YEAR,
    sameSite: "lax",
  });
}

export const config = {
  // Step 1: skip API routes, auth email links, Next internals, and files.
  matcher: ["/((?!api|auth|_next|_vercel|.*\\..*).*)"],
};
