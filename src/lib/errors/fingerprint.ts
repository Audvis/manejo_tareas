import { createHash } from "node:crypto";
import type { Frame } from "./normalized";

// design §8.6 (CWL-5, GEN-3, SEN-5): fingerprints that ignore volatile values
// (ids, numbers, timestamps, addresses) so repeats of the same error collapse
// into one error group per integration.

const MONTHS = "Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec";

const RULES: [RegExp, string | ((...m: string[]) => string)][] = [
  // 1. UUIDs
  [
    /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi,
    "<uuid>",
  ],
  // 2. Timestamps: ISO-8601 / RFC-3339, syslog, common log format
  [
    /\b\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?/g,
    "<ts>",
  ],
  [
    new RegExp(`\\b(?:${MONTHS}) {1,2}\\d{1,2} \\d{2}:\\d{2}:\\d{2}\\b`, "g"),
    "<ts>",
  ],
  [
    new RegExp(
      `\\b\\d{2}/(?:${MONTHS})/\\d{4}:\\d{2}:\\d{2}:\\d{2} [+-]\\d{4}`,
      "g",
    ),
    "<ts>",
  ],
  // 3. Email addresses
  [/\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/g, "<email>"],
  // 4. URLs: keep scheme://host/path, drop query string and fragment
  [
    /\b([a-z][a-z0-9+.-]*:\/\/[^\s/?#"'`<>]+)([^\s?#"'`<>]*)(?:\?[^\s#"'`<>]*)?(?:#[^\s"'`<>]*)?/gi,
    (_m, host: string, path: string) => `${host}${path}`,
  ],
  // 5. IPv4 (with optional port) and IPv6
  [/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d+)?\b/g, "<ip>"],
  [
    /(?<![\w:])(?=[0-9a-f:]*\d)(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{1,4}(?![\w:])/gi,
    "<ip>",
  ],
  // 6. AWS X-Ray trace ids (request ids are UUIDs, rule 1)
  [/\bRoot=1-[0-9a-f]{8}-[0-9a-f]{24}\b/gi, "<trace>"],
  [/\b1-[0-9a-f]{8}-[0-9a-f]{24}\b/gi, "<trace>"],
  // 7. Memory addresses
  [/\b0x[0-9a-f]+\b/gi, "<addr>"],
  // 8. Hex ids: ≥ 8 hex chars with at least one digit and one letter
  [/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{8,}\b/gi, "<hex>"],
  // 9. Quoted values
  [/'[^'\n]{0,200}?'|"[^"\n]{0,200}?"|`[^`\n]{0,200}?`/g, "<str>"],
  // 10. Numbers
  [/\b\d+(?:[.,]\d+)?\b/g, "<n>"],
];

/** Rules 1–11 of §8.6, applied in order on the first 2,000 chars. */
export function normalizeMessage(message: string): string {
  let out = message.slice(0, 2000);
  for (const [pattern, replacement] of RULES) {
    out = out.replace(pattern, replacement as string);
  }
  // 11. Collapse whitespace, trim, truncate
  return out.replace(/\s+/g, " ").trim().slice(0, 500);
}

/** Removes bundle hashes and query strings from file names. */
export function stripBuildHash(filename: string): string {
  return filename
    .replace(/\\/g, "/")
    .replace(/[?#].*$/, "")
    .replace(/[-.][0-9a-f]{8,}(?=[-./]|$)/gi, "");
}

function basename(path: string): string {
  const parts = path.split("/");
  return parts[parts.length - 1] ?? path;
}

/** `module ?? basename(file)` + function. Line/column numbers are ignored. */
export function normalizeFrame(frame: Frame): string {
  const where =
    frame.module ??
    basename(stripBuildHash(frame.filename ?? frame.abs_path ?? ""));
  return `${where}:${frame.function ?? "?"}`;
}

export function sha256Hex(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

/** Top 5 frames closest to the throw site, in-app frames preferred. */
export function fingerprintFrames(frames: Frame[]): Frame[] {
  const inApp = frames.filter((f) => f.in_app === true);
  return (inApp.length > 0 ? inApp : frames).slice(0, 5);
}

export type FingerprintInput = {
  /** Prefix and first hashed component: `logs`, `gen`, `sns`. */
  source: string;
  /** Log group (logs), service (generic), topic ARN (SNS non-alarm). */
  scope: string;
  errorType?: string;
  message: string;
  /** Innermost first. */
  frames: Frame[];
};

export function computeFingerprint(input: FingerprintInput): string {
  const parts = [
    input.source,
    input.scope,
    input.errorType ?? "",
    normalizeMessage(input.message),
    ...fingerprintFrames(input.frames).map(normalizeFrame),
  ];
  return `${input.source}:${sha256Hex(parts.join("\n"))}`;
}
