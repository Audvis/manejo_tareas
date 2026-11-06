"use server";

import { cookies } from "next/headers";
import { getLocale } from "next-intl/server";
import { z } from "zod";
import { LAST_ORG_COOKIE, LAST_ORG_MAX_AGE } from "@/lib/cookie-names";
import {
  createInvitationSchema,
  invitationRefSchema,
} from "@/lib/domain/schemas";
import { createClient } from "@/lib/supabase/server";
import { requireActionUser, requireOrgRole } from "@/server/auth/require";
import { AppError, toAppError } from "@/server/db/errors";
import {
  createInvitation as createInvitationService,
  revokeInvitation as revokeInvitationService,
} from "@/server/services/members";
import { withAction } from "./_with-action";

// design §6.1 invitations (AUTH-7, AC 9, ORG-5). Admins create and revoke
// them in Settings → Members and copy `${APP_URL}/${locale}/invite/${token}`.

export const createInvitation = withAction(
  "createInvitation",
  createInvitationSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    return createInvitationService(
      supabase,
      { orgId: input.orgId, actorKind: "user" },
      { email: input.email, role: input.role },
    );
  },
);

export const revokeInvitation = withAction(
  "revokeInvitation",
  invitationRefSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    await revokeInvitationService(
      supabase,
      { orgId: input.orgId, actorKind: "user" },
      input.invitationId,
    );
    return { revoked: true };
  },
);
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
