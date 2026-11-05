import { ORG_ROLES, type OrgRole } from "./enums";

/** `org_role` is ascending (viewer < member < admin < owner), as in SQL. */
export function roleAtLeast(
  role: OrgRole | null | undefined,
  min: OrgRole,
): boolean {
  if (!role) return false;
  return ORG_ROLES.indexOf(role) >= ORG_ROLES.indexOf(min);
}
