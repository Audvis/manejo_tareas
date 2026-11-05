import { defaultSchema } from "rehype-sanitize";

// design §10 / SEC-6: GitHub's sanitize schema (no raw HTML, no scripts,
// no event handlers) with link protocols limited to http, https, and mailto.
export const SAFE_PROTOCOLS = ["http", "https", "mailto"] as const;

export const sanitizeSchema = {
  ...defaultSchema,
  protocols: {
    ...defaultSchema.protocols,
    href: [...SAFE_PROTOCOLS],
    src: ["http", "https"],
  },
};

/**
 * react-markdown `urlTransform`: keeps relative URLs, anchors, and the safe
 * protocols; everything else (javascript:, data:, vbscript:…) becomes "".
 */
export function safeUrlTransform(url: string): string {
  const trimmed = url.trim();
  const colon = trimmed.indexOf(":");
  const firstSpecial = trimmed.search(/[/?#]/);
  if (colon === -1 || (firstSpecial !== -1 && colon > firstSpecial)) {
    return trimmed;
  }
  const protocol = trimmed.slice(0, colon).toLowerCase();
  return (SAFE_PROTOCOLS as readonly string[]).includes(protocol)
    ? trimmed
    : "";
}
