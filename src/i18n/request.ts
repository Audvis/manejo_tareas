import { getRequestConfig } from "next-intl/server";

// Minimal stub so the next-intl plugin can build. FEAT-003 replaces it with
// routing-aware locale resolution, messages/<locale>.json, and the tz cookie.
export default getRequestConfig(async () => ({
  locale: "es",
  messages: {},
}));
