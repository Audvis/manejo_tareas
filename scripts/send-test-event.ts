// design §15 step 9 (DX-7): sign a fixture and POST it to a local webhook.
// Usage:
//   npm run send:test-event -- <source> <fixture> [--integration <id>] [--secret <s>]
//     [--bad-signature] [--stale] [--new-event-id] [--url http://localhost:3000]
// <source>: sentry | sns | logs | generic. <fixture>: a name under
// fixtures/<dir>/ (without .json) or a path to any file (sent as-is, signed).
// Seed ids and secrets below match supabase/seed.sql (LOCAL ONLY values).
// SNS cannot be signed locally: the dev server must run with
// SNS_SIGNATURE_BYPASS=1 (ignored in production); --bad-signature then sends
// a non-AWS SigningCertURL, which is still rejected with 401.
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { basename, extname, resolve } from "node:path";
import { chunkEvents } from "../aws/log-forwarder/src/chunk";
import { groupLogEvents } from "../aws/log-forwarder/src/group";
import { signRequest } from "../src/lib/crypto/hmac";

type Source = "sentry" | "sns" | "logs" | "generic";

const SOURCES: Record<
  Source,
  { dir: string; segment: string; integrationId: string }
> = {
  sentry: {
    dir: "sentry",
    segment: "sentry",
    integrationId: "30000000-0000-4000-8000-000000000001",
  },
  sns: {
    dir: "sns",
    segment: "aws-sns",
    integrationId: "30000000-0000-4000-8000-000000000002",
  },
  logs: {
    dir: "cloudwatch-logs",
    segment: "aws-logs",
    integrationId: "30000000-0000-4000-8000-000000000003",
  },
  generic: {
    dir: "generic",
    segment: "generic",
    integrationId: "30000000-0000-4000-8000-000000000004",
  },
};

const SEED_SECRETS: Record<string, string> = {
  "30000000-0000-4000-8000-000000000001":
    "local-sentry-client-secret-demo-0001",
  "30000000-0000-4000-8000-000000000003": "local-logs-signing-secret-demo-0003",
  "30000000-0000-4000-8000-000000000004":
    "local-generic-signing-secret-demo-0004",
  "30000000-0000-4000-8000-000000000005":
    "local-generic-signing-secret-acme-0005",
};

const STALE_SECONDS = 600;

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

type Request = { headers: Record<string, string>; body: string };

function hmacHeaders(secret: string, body: string): Record<string, string> {
  const nowSec =
    Math.floor(Date.now() / 1000) - (flag("stale") ? STALE_SECONDS : 0);
  const signed = signRequest(secret, body, nowSec);
  return {
    "content-type": "application/json",
    "x-webhook-timestamp": signed.timestamp,
    "x-webhook-signature": flag("bad-signature")
      ? `v1=${"0".repeat(64)}`
      : signed.signature,
  };
}

/** From the fixture name, or the file name when a path is given. */
function sentryResource(fixture: string): string {
  const name = basename(fixture, extname(fixture));
  if (name.startsWith("issue")) return "issue";
  if (name === "installation") return "installation";
  return "event_alert";
}

function buildSentry(
  fixture: string,
  json: Record<string, unknown> | null,
  text: string,
  secret: string,
): Request[] {
  let body = text;
  if (json && flag("new-event-id")) {
    const data = (json.data ?? {}) as Record<string, Record<string, unknown>>;
    const id = randomBytes(16).toString("hex");
    if (data.event) data.event.event_id = id;
    if (data.error) data.error.event_id = id;
    const lastEvent = data.issue?.lastEvent as
      Record<string, unknown> | undefined;
    if (lastEvent) lastEvent.id = id;
    body = JSON.stringify(json);
  }
  const signature = createHmac("sha256", secret).update(body).digest("hex");
  return [
    {
      body,
      headers: {
        "content-type": "application/json",
        "sentry-hook-resource": sentryResource(fixture),
        "sentry-hook-timestamp": String(Math.floor(Date.now() / 1000)),
        "sentry-hook-signature": flag("bad-signature")
          ? "0".repeat(64)
          : signature,
        "request-id": randomUUID(),
      },
    },
  ];
}

function buildSns(
  json: Record<string, unknown> | null,
  text: string,
): Request[] {
  let body = text;
  if (json) {
    if (flag("new-event-id")) json.MessageId = randomUUID();
    if (flag("bad-signature")) {
      json.SigningCertURL = "https://evil.example.com/cert.pem";
    }
    body = JSON.stringify(json);
  }
  return [
    {
      body,
      headers: {
        "content-type": "text/plain; charset=UTF-8",
        "x-amz-sns-message-type": String(json?.Type ?? "Notification"),
        "x-amz-sns-message-id": String(json?.MessageId ?? ""),
        "x-amz-sns-topic-arn": String(json?.TopicArn ?? ""),
      },
    },
  ];
}

type DecodedBatch = {
  messageType: string;
  owner: string;
  logGroup: string;
  logStream: string;
  subscriptionFilters: string[];
  logEvents: { id: string; timestamp: number; message: string }[];
};

/** Same transformation as the Lambda: group → chunk → sign each chunk. */
function buildLogs(
  json: Record<string, unknown> | null,
  text: string,
  secret: string,
): Request[] {
  if (!json || !Array.isArray(json.logEvents)) {
    return [{ body: text, headers: hmacHeaders(secret, text) }];
  }
  const batch = json as unknown as DecodedBatch;
  if (batch.messageType === "CONTROL_MESSAGE") {
    console.log("CONTROL_MESSAGE: the Lambda drops it, nothing is sent.");
    return [];
  }
  const suffix = flag("new-event-id")
    ? `-${randomBytes(4).toString("hex")}`
    : "";
  const shift = flag("new-event-id") ? 1000 : 0;
  const events = batch.logEvents.map((e) => ({
    ...e,
    id: `${e.id}${suffix}`,
    timestamp: e.timestamp + shift,
  }));
  const chunks = chunkEvents(
    {
      owner: batch.owner,
      region: arg("region") ?? "us-east-1",
      logGroup: batch.logGroup,
      logStream: batch.logStream,
      subscriptionFilters: batch.subscriptionFilters,
    },
    groupLogEvents(events),
  );
  return chunks.map((chunk) => {
    const body = JSON.stringify(chunk.body);
    return {
      body,
      headers: {
        ...hmacHeaders(secret, body),
        "x-webhook-id": chunk.body.batchId,
      },
    };
  });
}

function buildGeneric(
  json: Record<string, unknown> | null,
  text: string,
  secret: string,
): Request[] {
  let body = text;
  if (json && flag("new-event-id")) {
    json.eventId = `${String(json.eventId ?? "evt")}-${randomBytes(4).toString("hex")}`;
    body = JSON.stringify(json);
  }
  return [{ body, headers: hmacHeaders(secret, body) }];
}

async function main(): Promise<number> {
  const [source, fixture] = process.argv
    .slice(2)
    .filter((a) => !a.startsWith("--"));
  if (!source || !fixture || !(source in SOURCES)) {
    console.error(
      "Usage: npm run send:test-event -- <sentry|sns|logs|generic> <fixture> [--integration <id>] [--secret <s>] [--bad-signature] [--stale] [--new-event-id] [--url <base>]",
    );
    return 2;
  }
  const config = SOURCES[source as Source];
  const integrationId = arg("integration") ?? config.integrationId;
  const secret = arg("secret") ?? SEED_SECRETS[integrationId] ?? "";
  const root = resolve(import.meta.dirname, "..");
  const file = existsSync(fixture)
    ? resolve(fixture)
    : resolve(root, "fixtures", config.dir, `${fixture}.json`);
  if (!existsSync(file)) {
    console.error(`Fixture not found: ${file}`);
    return 2;
  }
  const text = readFileSync(file, "utf8");
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(text) as Record<string, unknown>;
  } catch {
    json = null;
  }
  if (!secret && source !== "sns") {
    console.error(`No secret for integration ${integrationId}; pass --secret.`);
    return 2;
  }

  const requests =
    source === "sentry"
      ? buildSentry(fixture, json, text, secret)
      : source === "sns"
        ? buildSns(json, text)
        : source === "logs"
          ? buildLogs(json, text, secret)
          : buildGeneric(json, text, secret);

  const base = (arg("url") ?? "http://localhost:3000").replace(/\/+$/, "");
  const url = `${base}/api/webhooks/${config.segment}/${integrationId}`;
  for (const [i, request] of requests.entries()) {
    const res = await fetch(url, {
      method: "POST",
      headers: request.headers,
      body: request.body,
    });
    const responseText = await res.text();
    const label =
      requests.length > 1 ? ` [chunk ${i + 1}/${requests.length}]` : "";
    console.log(
      `${source}/${fixture}${label} -> ${res.status} ${responseText} (x-request-id: ${res.headers.get("x-request-id") ?? "-"})`,
    );
  }
  return 0;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
