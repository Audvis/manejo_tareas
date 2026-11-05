import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/server/env";
import { log } from "@/server/log";
import { nextPath, requestLocale } from "../next-target";

// design §6.1: PKCE fallback for Supabase's default email templates.
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const locale = requestLocale(request);

  if (code) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) {
      const target = nextPath(request, env.NEXT_PUBLIC_APP_URL) ?? `/${locale}`;
      return NextResponse.redirect(new URL(target, request.url));
    }
    log.info("auth.callback.failed", { outcome: error.code ?? "unknown" });
  }

  return NextResponse.redirect(
    new URL(`/${locale}/login?error=link_invalid`, request.url),
  );
}
