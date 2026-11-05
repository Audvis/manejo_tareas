import "server-only";
import type { User } from "@supabase/supabase-js";
import { getLocale } from "next-intl/server";
import type { OrgRole } from "@/lib/domain/enums";
import { roleAtLeast } from "@/lib/domain/roles";
import { createClient } from "@/lib/supabase/server";
import { redirect } from "@/i18n/navigation";
import { AppError } from "@/server/db/errors";
import { getUser } from "./session";

/** For pages: the signed-in user, else a redirect to the localized login. */
export async function requireUser(): Promise<User> {
  const user = await getUser();
  if (!user) {
    const locale = await getLocale();
    return redirect({ href: "/login", locale });
  }
  return user;
}

/** For actions: the signed-in user, else `forbidden`. */
export async function requireActionUser(): Promise<User> {
  const user = await getUser();
  if (!user) throw new AppError("forbidden");
  return user;
}

/**
 * UX-level role check for actions (RLS stays authoritative). Returns the
 * caller's role in `orgId`, or throws `forbidden` when below `min`.
 */
export async function requireOrgRole(
  orgId: string,
  min: OrgRole,
): Promise<{ user: User; role: OrgRole }> {
  const user = await requireActionUser();
  const supabase = await createClient();
  const { data } = await supabase
    .from("organization_members")
    .select("role")
    .eq("organization_id", orgId)
    .eq("user_id", user.id)
    .maybeSingle();
  const role = data?.role ?? null;
  if (!role || !roleAtLeast(role, min)) throw new AppError("forbidden");
  return { user, role };
}
