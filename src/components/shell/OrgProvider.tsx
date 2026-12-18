"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { OrgRole } from "@/lib/domain/enums";

export type OrgContextValue = {
  org: { id: string; name: string; slug: string };
  role: OrgRole;
};

const OrgContext = createContext<OrgContextValue | null>(null);

/** design §6.2: `{ org, role }` for client components under [orgSlug]. */
export function OrgProvider({
  value,
  children,
}: {
  value: OrgContextValue;
  children: ReactNode;
}) {
  return <OrgContext.Provider value={value}>{children}</OrgContext.Provider>;
}

export function useOrg(): OrgContextValue {
  const value = useContext(OrgContext);
  if (!value) throw new Error("useOrg must be used inside <OrgProvider>");
  return value;
}

/** The org context, or null outside an org (public pages, tests). */
export function useOptionalOrg(): OrgContextValue | null {
  return useContext(OrgContext);
}
