// Sentry base URL policy (review fix, SSRF). The base URL is chosen by an org
// admin and fetched server-side with the integration's token, so it must be a
// bare origin on an allowed host: sentry.io, *.sentry.io, or a host the
// operator lists in SENTRY_ALLOWED_HOSTS (self-hosted Sentry). http and
// localhost are accepted only when the policy allows it (development).

export const SENTRY_CLOUD_HOST = "sentry.io";

export type SentryUrlPolicy = {
  /** Extra `host` or `host:port` entries, lowercase. */
  extraHosts: readonly string[];
  /** Development only: accept http(s)://localhost / 127.0.0.1 / [::1]. */
  allowLocalhost: boolean;
};

export type SentryUrlReason =
  | "invalid_url"
  | "query_or_fragment"
  | "userinfo"
  | "path"
  | "protocol"
  | "host_not_allowed";

export type SentryUrlCheck =
  | { ok: true; origin: string; local: boolean }
  | { ok: false; reason: SentryUrlReason };

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** `SENTRY_ALLOWED_HOSTS` → normalized entries (comma or space separated). */
export function parseSentryHostList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(/[\s,]+/)
    .map((h) => h.trim().toLowerCase().replace(/\.$/, ""))
    .filter((h) => h.length > 0);
}

/** Shape rules that do not depend on the host policy. */
export function parseSentryOrigin(
  value: string,
): { ok: true; url: URL } | { ok: false; reason: SentryUrlReason } {
  // A `?` or `#` would neutralize the API path appended at fetch time.
  if (/[?#\\]/.test(value)) return { ok: false, reason: "query_or_fragment" };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, reason: "invalid_url" };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, reason: "protocol" };
  }
  if (url.username || url.password) return { ok: false, reason: "userinfo" };
  if (url.pathname !== "/") return { ok: false, reason: "path" };
  return { ok: true, url };
}

export function checkSentryBaseUrl(
  value: string,
  policy: SentryUrlPolicy,
): SentryUrlCheck {
  const shape = parseSentryOrigin(value);
  if (!shape.ok) return shape;
  const { url } = shape;
  const hostname = url.hostname.toLowerCase();
  if (LOCAL_HOSTS.has(hostname)) {
    return policy.allowLocalhost
      ? { ok: true, origin: url.origin, local: true }
      : { ok: false, reason: "host_not_allowed" };
  }
  if (url.protocol !== "https:") return { ok: false, reason: "protocol" };
  const cloud =
    !url.port &&
    (hostname === SENTRY_CLOUD_HOST ||
      hostname.endsWith(`.${SENTRY_CLOUD_HOST}`));
  if (cloud || policy.extraHosts.includes(url.host.toLowerCase())) {
    return { ok: true, origin: url.origin, local: false };
  }
  return { ok: false, reason: "host_not_allowed" };
}
