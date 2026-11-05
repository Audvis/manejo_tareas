import { createServerClient } from "@supabase/ssr";
import type { User } from "@supabase/supabase-js";
import type { NextRequest, NextResponse } from "next/server";
import type { Database } from "./database.types";

/**
 * design §2.5 step 4: refreshes the Supabase session for this request and
 * writes the refreshed cookies onto `response` (the next-intl response).
 * Uses getUser(), which validates the JWT with the Auth server.
 */
export async function updateSession(
  request: NextRequest,
  response: NextResponse,
): Promise<{ user: User | null; cookies: NextResponse["cookies"] }> {
  const supabase = createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          for (const { name, value, options } of cookiesToSet) {
            request.cookies.set(name, value);
            response.cookies.set(name, value, options);
          }
        },
      },
    },
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { user, cookies: response.cookies };
}
