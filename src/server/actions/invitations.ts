"use server";

import { cookies } from "next/headers";
import { getLocale } from "next-intl/server";
import { z } from "zod";
import { LAST_ORG_COOKIE, LAST_ORG_MAX_AGE } from "@/lib/cookie-names";
import { createClient } from "@/lib/supabase/server";
import { requireActionUser } from "@/server/auth/require";
import { AppError, toAppError } from "@/server/db/errors";
import { withAction } from "./_with-action";

// design §6.1 invitations (AUTH-7, AC 9). Creating and revoking invitations
// is part of the members settings (FEAT-004).
export const acceptInvitation = withAction(
  "acceptInvitation",
  z.object({ token: z.string().min(16).max(128) }),
  async ({ token }) => {
    await requireActionUser();
    const supabase = await createClient();
    const { data: orgId, error } = await supabase.rpc("accept_invitation", {
      p_token: token,
    });
    if (error) throw toAppError(error);
    const { data: org } = await supabase
      .from("organizations")
      .select("slug")
      .eq("id", orgId)
      .maybeSingle();
    if (!org) throw new AppError("not_found");
    (await cookies()).set(LAST_ORG_COOKIE, org.slug, {
      path: "/",
      maxAge: LAST_ORG_MAX_AGE,
      sameSite: "lax",
    });
    return { redirectTo: `/${await getLocale()}/${org.slug}` };
  },
);
