// design §8.8 (AC 42, SEC-7): SigningCertURL and SubscribeURL must point at
// the SNS endpoint of the topic's own region over plain HTTPS. Validated
// before any outbound request.

const SNS_HOST = /^sns\.([a-z0-9-]+)\.amazonaws\.com(\.cn)?$/;

/** `arn:aws:sns:us-east-1:123456789012:topic` → `us-east-1`. */
export function regionFromArn(arn: string): string | null {
  const parts = arn.split(":");
  return parts.length >= 6 && parts[3] ? parts[3] : null;
}

export function validateSnsUrl(
  value: string,
  topicArn: string,
  options: { requirePem?: boolean } = {},
): URL | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.port !== "" || url.username !== "" || url.password !== "") {
    return null;
  }
  const host = SNS_HOST.exec(url.hostname);
  if (!host) return null;
  if (host[1] !== regionFromArn(topicArn)) return null;
  if (options.requirePem && !url.pathname.endsWith(".pem")) return null;
  return url;
}

export function validateCertUrl(value: string, topicArn: string): URL | null {
  return validateSnsUrl(value, topicArn, { requirePem: true });
}
