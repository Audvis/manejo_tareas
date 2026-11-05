"use server";

import { z } from "zod";
import { LOCALES } from "@/lib/domain/schemas";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/server/auth/session";
import { toAppError } from "@/server/db/errors";
import { withAction } from "./_with-action";

// design §6.3: the language switcher persists the choice on the profile when
// signed in. Signed out, only the URL and NEXT_LOCALE change.
export const setLocale = withAction(
  "setLocale",
  z.object({ locale: z.enum(LOCALES) }),
  async ({ locale }) => {
    const user = await getUser();
    if (!user) return { saved: false };
    const supabase = await createClient();
    const { error } = await supabase
      .from("profiles")
      .update({ locale })
      .eq("id", user.id);
    if (error) throw toAppError(error);
    return { saved: true };
  },
);
