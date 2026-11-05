"use client";

import { useEffect } from "react";
import { useRouter } from "@/i18n/navigation";

const ONE_YEAR = 60 * 60 * 24 * 365;

function readCookie(name: string): string | null {
  const match = document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : null;
}

/**
 * design §6.3 (I18N-5): stores the browser time zone in the `tz` cookie and
 * re-renders once, so server and client format dates with the same zone.
 */
export function TimeZoneCookie() {
  const router = useRouter();

  useEffect(() => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!zone || readCookie("tz") === zone) return;
    document.cookie = `tz=${encodeURIComponent(zone)}; Path=/; Max-Age=${ONE_YEAR}; SameSite=Lax`;
    router.refresh();
  }, [router]);

  return null;
}
