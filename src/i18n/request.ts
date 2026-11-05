import { cookies } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { env } from "@/server/env";
import { isLocale, routing } from "./routing";

// Node's list omits "UTC", which is a valid zone and the documented default.
const timeZones = new Set<string>([
  "UTC",
  ...Intl.supportedValuesOf("timeZone"),
]);

/** The `tz` cookie when it names a real IANA zone, else DEFAULT_TIME_ZONE (I18N-5). */
async function resolveTimeZone(): Promise<string> {
  const fromCookie = (await cookies()).get("tz")?.value;
  if (fromCookie && timeZones.has(fromCookie)) return fromCookie;
  return env.DEFAULT_TIME_ZONE;
}

export default getRequestConfig(async ({ requestLocale }) => {
  const requested = await requestLocale;
  const locale = isLocale(requested) ? requested : routing.defaultLocale;
  return {
    locale,
    timeZone: await resolveTimeZone(),
    messages: (await import(`../../messages/${locale}.json`)).default,
  };
});
