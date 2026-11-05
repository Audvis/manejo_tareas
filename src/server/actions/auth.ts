"use server";

import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { isLocale, routing, type Locale } from "@/i18n/routing";
import { resolveNext } from "@/lib/domain/safe-next";
import {
  forgotPasswordSchema,
  magicLinkSchema,
  signInSchema,
  signUpSchema,
  updatePasswordSchema,
} from "@/lib/domain/schemas";
import { createClient, type ServerSupabase } from "@/lib/supabase/server";
import { toAuthAppError } from "@/server/auth/auth-errors";
import { env } from "@/server/env";
import { withAction } from "./_with-action";

// design §6.1: auth flows. Every Supabase AuthError goes through
// authErrorKey; the English message is never returned.

async function currentLocale(): Promise<Locale> {
  const locale = await getLocale();
  return isLocale(locale) ? locale : routing.defaultLocale;
}

/** The profile's language wins after login (design §6.3 point 3). */
async function profileLocale(
  supabase: ServerSupabase,
  userId: string,
  fallback: Locale,
): Promise<Locale> {
  const { data } = await supabase
    .from("profiles")
    .select("locale")
    .eq("id", userId)
    .maybeSingle();
  return isLocale(data?.locale) ? data.locale : fallback;
}

/** Absolute URL for email links; GoTrue checks it against the allow-list. */
function emailRedirect(path: string): string {
  const pathOnly = path.split(/[?#]/)[0] ?? "/";
  return new URL(pathOnly, env.NEXT_PUBLIC_APP_URL).toString();
}

export const signIn = withAction("signIn", signInSchema, async (input) => {
  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({
    email: input.email,
    password: input.password,
  });
  if (error) throw toAuthAppError(error, "sign_in");
  const locale = await profileLocale(
    supabase,
    data.user.id,
    await currentLocale(),
  );
  return { redirectTo: resolveNext(input.next, locale, routing.locales) };
});

export const signUp = withAction("signUp", signUpSchema, async (input) => {
  const supabase = await createClient();
  const locale = await currentLocale();
  const next = resolveNext(input.next, locale, routing.locales);
  const { data, error } = await supabase.auth.signUp({
    email: input.email,
    password: input.password,
    options: {
      data: { display_name: input.displayName, locale },
      emailRedirectTo: emailRedirect(next),
    },
  });
  if (error) throw toAuthAppError(error, "sign_up");
  // With confirmations enabled there is no session until the email link.
  return data.session
    ? { redirectTo: next, confirmEmail: false }
    : { redirectTo: null, confirmEmail: true };
});

export const sendMagicLink = withAction(
  "sendMagicLink",
  magicLinkSchema,
  async (input) => {
    const supabase = await createClient();
    const locale = await currentLocale();
    const { error } = await supabase.auth.signInWithOtp({
      email: input.email,
      options: {
        shouldCreateUser: true,
        emailRedirectTo: emailRedirect(
          resolveNext(input.next, locale, routing.locales),
        ),
      },
    });
    if (error) throw toAuthAppError(error, "magic_link");
    return { sent: true };
  },
);

export const requestPasswordReset = withAction(
  "requestPasswordReset",
  forgotPasswordSchema,
  async (input) => {
    const supabase = await createClient();
    const locale = await currentLocale();
    const { error } = await supabase.auth.resetPasswordForEmail(input.email, {
      redirectTo: emailRedirect(`/${locale}/reset-password`),
    });
    if (error) throw toAuthAppError(error, "reset_password");
    return { sent: true };
  },
);

export const updatePassword = withAction(
  "updatePassword",
  updatePasswordSchema,
  async (input) => {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user)
      throw toAuthAppError({ code: "session_expired" }, "update_password");
    const { error } = await supabase.auth.updateUser({
      password: input.password,
    });
    if (error) throw toAuthAppError(error, "update_password");
    const locale = await profileLocale(
      supabase,
      user.id,
      await currentLocale(),
    );
    return { redirectTo: `/${locale}` };
  },
);

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  const locale = await currentLocale();
  redirect({ href: "/login", locale });
}
