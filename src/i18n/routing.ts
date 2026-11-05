import { defineRouting } from "next-intl/routing";

// design §6.3: Spanish first, English second. localeDetection is off so a
// first visit always renders Spanish; the proxy handles the NEXT_LOCALE cookie.
export const routing = defineRouting({
  locales: ["es", "en"],
  defaultLocale: "es",
  localePrefix: "always",
  localeDetection: false,
});

export type Locale = (typeof routing.locales)[number];

export function isLocale(value: unknown): value is Locale {
  return (
    typeof value === "string" &&
    (routing.locales as readonly string[]).includes(value)
  );
}
