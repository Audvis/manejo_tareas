"use server";

import { cookies } from "next/headers";
import { LAST_ORG_COOKIE, LAST_ORG_MAX_AGE } from "@/lib/cookie-names";
import { createOrgSchema } from "@/lib/domain/schemas";
import { createClient } from "@/lib/supabase/server";
import { requireActionUser } from "@/server/auth/require";
import { AppError, toAppError } from "@/server/db/errors";
import { env } from "@/server/env";
import { withAction } from "./_with-action";

// design §6.1 signup gate (Q2) and §4.8 create_organization (MT-3).
export const createOrganization = withAction(
  "createOrganization",
  createOrgSchema,
  async (input) => {
    if (!env.ORG_CREATION_ENABLED) throw new AppError("org_creation_disabled");
    await requireActionUser();
    const supabase = await createClient();
    const { data, error } = await supabase.rpc("create_organization", {
      p_name: input.name,
      p_slug: input.slug,
    });
    if (error) throw toAppError(error);
    if (!data) throw new AppError("internal_error");
    (await cookies()).set(LAST_ORG_COOKIE, data.slug, {
      path: "/",
      maxAge: LAST_ORG_MAX_AGE,
      sameSite: "lax",
    });
    return { slug: data.slug };
  },
);
