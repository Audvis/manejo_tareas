"use server";

import { cookies } from "next/headers";
import { LAST_ORG_COOKIE } from "@/lib/cookie-names";
import {
  memberRefSchema,
  memberRoleSchema,
  orgRefSchema,
} from "@/lib/domain/schemas";
import { createClient } from "@/lib/supabase/server";
import { requireActionUser, requireOrgRole } from "@/server/auth/require";
import {
  changeMemberRole as changeMemberRoleService,
  removeMember as removeMemberService,
  transferOwnership as transferOwnershipService,
} from "@/server/services/members";
import { withAction } from "./_with-action";

// ORG-4 / MT-4 / AC 4. Role checks here are UX; RLS and the last-owner
// trigger decide (their errors come back as translated codes).

const userCtx = (orgId: string) => ({ orgId, actorKind: "user" as const });

export const changeMemberRole = withAction(
  "changeMemberRole",
  memberRoleSchema,
  async (input) => {
    await requireOrgRole(
      input.orgId,
      input.role === "owner" ? "owner" : "admin",
    );
    const supabase = await createClient();
    await changeMemberRoleService(
      supabase,
      userCtx(input.orgId),
      input.userId,
      input.role,
    );
    return { role: input.role };
  },
);

export const removeMember = withAction(
  "removeMember",
  memberRefSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "admin");
    const supabase = await createClient();
    await removeMemberService(supabase, userCtx(input.orgId), input.userId);
    return { removed: true };
  },
);

export const leaveOrganization = withAction(
  "leaveOrganization",
  orgRefSchema,
  async (input) => {
    const user = await requireActionUser();
    const supabase = await createClient();
    await removeMemberService(supabase, userCtx(input.orgId), user.id);
    (await cookies()).delete(LAST_ORG_COOKIE);
    return { left: true };
  },
);

export const transferOwnership = withAction(
  "transferOwnership",
  memberRefSchema,
  async (input) => {
    await requireOrgRole(input.orgId, "owner");
    const supabase = await createClient();
    await transferOwnershipService(
      supabase,
      userCtx(input.orgId),
      input.userId,
    );
    return { transferred: true };
  },
);
