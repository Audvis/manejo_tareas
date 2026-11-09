import { verify as cryptoVerify, X509Certificate } from "node:crypto";
import { validateCertUrl } from "./cert-url";
import type { SnsEnvelope } from "./schemas";

// design §8.8 (CWA-2, AC 42, AC 44): AWS SNS message signature verification.
// The fetcher is injected so tests never reach the network.

export type SnsVerifyFailure =
  | "cert_url_invalid"
  | "cert_fetch_failed"
  | "cert_invalid"
  | "cert_expired"
  | "unsupported_version"
  | "signature_mismatch"
  | "topic_not_allowed";

export type SnsVerifyResult =
  { ok: true } | { ok: false; reason: SnsVerifyFailure };

export type SnsVerifyDeps = {
  /** Returns the PEM text. Must use redirect: "error" and a timeout. */
  fetchCert: (url: string) => Promise<string>;
  now?: Date;
  /** Skips the certificate fetch and RSA check (dev-only flag, never prod). */
  skipSignature?: boolean;
};

const NOTIFICATION_KEYS = [
  "Message",
  "MessageId",
  "Subject",
  "Timestamp",
  "TopicArn",
  "Type",
] as const;
const CONFIRMATION_KEYS = [
  "Message",
  "MessageId",
  "SubscribeURL",
  "Timestamp",
  "Token",
  "TopicArn",
  "Type",
] as const;

/** The string AWS signs: `key\nvalue\n` for each key, in this order. */
export function canonicalString(envelope: SnsEnvelope): string {
  const record = envelope as unknown as Record<string, string | undefined>;
  const keys =
    envelope.Type === "Notification" ? NOTIFICATION_KEYS : CONFIRMATION_KEYS;
  let out = "";
  for (const key of keys) {
    const value = record[key];
    if (key === "Subject" && value === undefined) continue;
    out += `${key}\n${value}\n`;
  }
  return out;
}

const CERT_TTL_MS = 60 * 60_000;
const CERT_CACHE_MAX = 20;
const certCache = new Map<string, { cert: X509Certificate; at: number }>();

export function clearSnsCertCache(): void {
  certCache.clear();
}

async function loadCert(
  url: string,
  deps: SnsVerifyDeps,
  now: Date,
): Promise<X509Certificate | SnsVerifyFailure> {
  const cached = certCache.get(url);
  if (cached && now.getTime() - cached.at < CERT_TTL_MS) return cached.cert;
  let pem: string;
  try {
    pem = await deps.fetchCert(url);
  } catch {
    return "cert_fetch_failed";
  }
  let cert: X509Certificate;
  try {
    cert = new X509Certificate(pem);
  } catch {
    return "cert_invalid";
  }
  if (certCache.size >= CERT_CACHE_MAX) {
    const oldest = certCache.keys().next().value;
    if (oldest !== undefined) certCache.delete(oldest);
  }
  certCache.set(url, { cert, at: now.getTime() });
  return cert;
}

export async function verifySnsMessage(
  envelope: SnsEnvelope,
  allowedTopicArns: string[],
  deps: SnsVerifyDeps,
): Promise<SnsVerifyResult> {
  const now = deps.now ?? new Date();
  if (!validateCertUrl(envelope.SigningCertURL, envelope.TopicArn)) {
    return { ok: false, reason: "cert_url_invalid" };
  }
  if (
    allowedTopicArns.length > 0 &&
    !allowedTopicArns.includes(envelope.TopicArn)
  ) {
    return { ok: false, reason: "topic_not_allowed" };
  }
  const algorithm =
    envelope.SignatureVersion === "1"
      ? "RSA-SHA1"
      : envelope.SignatureVersion === "2"
        ? "RSA-SHA256"
        : null;
  if (!algorithm) return { ok: false, reason: "unsupported_version" };
  if (deps.skipSignature) return { ok: true };

  const cert = await loadCert(envelope.SigningCertURL, deps, now);
  if (typeof cert === "string") return { ok: false, reason: cert };
  if (
    now.getTime() < new Date(cert.validFrom).getTime() ||
    now.getTime() > new Date(cert.validTo).getTime()
  ) {
    return { ok: false, reason: "cert_expired" };
  }
  let valid = false;
  try {
    valid = cryptoVerify(
      algorithm,
      Buffer.from(canonicalString(envelope), "utf8"),
      cert.publicKey,
      Buffer.from(envelope.Signature, "base64"),
    );
  } catch {
    valid = false;
  }
  return valid ? { ok: true } : { ok: false, reason: "signature_mismatch" };
}
