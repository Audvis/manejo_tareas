import "server-only";
import type { User } from "@supabase/supabase-js";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/** The validated current user (getUser hits the Auth server), once per request. */
export const getUser = cache(async (): Promise<User | null> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return user;
});

export type Profile = {
  id: string;
  email: string;
  display_name: string;
  avatar_url: string | null;
  locale: string;
};

/** The current user's profile row, or null when signed out. */
export const getProfile = cache(async (): Promise<Profile | null> => {
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("id, email, display_name, avatar_url, locale")
    .eq("id", user.id)
    .maybeSingle();
  return data;
});
