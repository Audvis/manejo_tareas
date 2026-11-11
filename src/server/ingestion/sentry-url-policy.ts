import "server-only";
import {
  checkSentryBaseUrl,
  parseSentryHostList,
  type SentryUrlCheck,
} from "@/lib/errors/sentry-url";
import { devFlag, env } from "@/server/env";

/** Sentry base URL check with the deployment's policy (§8.2, SSRF fix). */
export function checkConfiguredSentryUrl(value: string): SentryUrlCheck {
  return checkSentryBaseUrl(value, {
    extraHosts: parseSentryHostList(env.SENTRY_ALLOWED_HOSTS),
    allowLocalhost: devFlag(true),
  });
}
