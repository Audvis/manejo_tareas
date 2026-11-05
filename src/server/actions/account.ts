"use server";

import { accountSchema } from "@/lib/domain/schemas";
import { createClient } from "@/lib/supabase/server";
import { requireActionUser } from "@/server/auth/require";
import { AppError, toAppError } from "@/server/db/errors";
import { withAction } from "./_with-action";

// Account page: display name, avatar URL, locale (profiles column grants, §5.0).
export const updateAccount = withAction(
  "updateAccount",
  accountSchema,
  async (input) => {
    const user = await requireActionUser();
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("profiles")
      .update({
        display_name: input.displayName,
        avatar_url: input.avatarUrl || null,
        locale: input.locale,
      })
      .eq("id", user.id)
      .select("locale")
      .maybeSingle();
    if (error) throw toAppError(error);
    if (!data) throw new AppError("forbidden");
    return { locale: data.locale };
  },
);
