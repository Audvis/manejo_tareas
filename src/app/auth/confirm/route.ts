import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { env } from "@/server/env";
import { log } from "@/server/log";
import { nextPath, requestLocale } from "../next-target";

const OTP_TYPES = new Set<EmailOtpType>([
  "email",
  "magiclink",
  "signup",
  "recovery",
  "invite",
  "email_change",
]);

// design §6.1: token_hash + verifyOtp, so links work in any browser.
export async function GET(request: NextRequest) {
  const tokenHash = request.nextUrl.searchParams.get("token_hash");
  const type = request.nextUrl.searchParams.get("type") as EmailOtpType | null;
  const locale = requestLocale(request);

  if (tokenHash && type && OTP_TYPES.has(type)) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({
      type,
      token_hash: tokenHash,
    });
    if (!error) {
      const fallback =
        type === "recovery" ? `/${locale}/reset-password` : `/${locale}`;
      const target = nextPath(request, env.NEXT_PUBLIC_APP_URL) ?? fallback;
      return NextResponse.redirect(new URL(target, request.url));
    }
    log.info("auth.confirm.failed", { outcome: error.code ?? "unknown", type });
  }

  return NextResponse.redirect(
    new URL(`/${locale}/login?error=link_invalid`, request.url),
  );
}
