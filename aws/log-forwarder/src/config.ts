import {
  GetSecretValueCommand,
  SecretsManagerClient,
} from "@aws-sdk/client-secrets-manager";

// design §9: the signing secret is read from Secrets Manager once per
// container. INGEST_URL must be https (http only for localhost tests).

export type ForwarderConfig = {
  ingestUrl: string;
  secret: string;
  maxBodyBytes: number;
  maxEvents: number;
};

let cached: Promise<ForwarderConfig> | undefined;

export function validateIngestUrl(value: string | undefined): string {
  if (!value) throw new Error("INGEST_URL is not set");
  const url = new URL(value);
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new Error("INGEST_URL must use https");
  }
  return url.toString();
}

function positiveInt(value: string | undefined, fallback: number): number {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

async function load(): Promise<ForwarderConfig> {
  const ingestUrl = validateIngestUrl(process.env.INGEST_URL);
  const secretArn = process.env.SIGNING_SECRET_ARN;
  if (!secretArn) throw new Error("SIGNING_SECRET_ARN is not set");
  const client = new SecretsManagerClient({});
  const res = await client.send(
    new GetSecretValueCommand({ SecretId: secretArn }),
  );
  const secret = res.SecretString?.trim();
  if (!secret) throw new Error("the signing secret is empty");
  return {
    ingestUrl,
    secret,
    maxBodyBytes: positiveInt(process.env.MAX_BODY_BYTES, 900_000),
    maxEvents: Math.min(positiveInt(process.env.MAX_EVENTS, 500), 500),
  };
}

export function getConfig(): Promise<ForwarderConfig> {
  cached ??= load().catch((err) => {
    cached = undefined;
    throw err;
  });
  return cached;
}
