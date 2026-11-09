import { signBody } from "./sign";

// design §9: POST each chunk with a 10 s timeout. Network errors, 429 and
// 5xx are retried with exponential backoff and jitter (max 4 retries);
// other 4xx are permanent. Dedup on the app side makes retries safe.

const BACKOFF_MS = [500, 1000, 2000, 4000];
const TIMEOUT_MS = 10_000;

export class PermanentSendError extends Error {}

export type SendDeps = {
  fetch: typeof fetch;
  sleep: (ms: number) => Promise<void>;
  log: (
    level: "WARN" | "ERROR",
    msg: string,
    fields: Record<string, unknown>,
  ) => void;
  now?: () => number;
};

const defaultDeps: SendDeps = {
  fetch: (...args) => fetch(...args),
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  log: (level, msg, fields) =>
    (level === "ERROR" ? console.error : console.warn)(
      JSON.stringify({ level, msg, ...fields }),
    ),
};

async function errorCode(res: Response): Promise<string | undefined> {
  try {
    const data = (await res.json()) as { error?: unknown; status?: unknown };
    return typeof data.error === "string" ? data.error : undefined;
  } catch {
    return undefined;
  }
}

export async function sendChunk(
  url: string,
  secret: string,
  body: string,
  batchId: string,
  deps: SendDeps = defaultDeps,
): Promise<{ status: number; result?: string }> {
  for (let attempt = 0; ; attempt++) {
    const nowSec = Math.floor((deps.now?.() ?? Date.now()) / 1000);
    let retryable: string;
    try {
      const res = await deps.fetch(url, {
        method: "POST",
        headers: signBody(secret, body, nowSec, batchId),
        body,
        signal: AbortSignal.timeout(TIMEOUT_MS),
        redirect: "error",
      });
      if (res.ok) {
        let result: string | undefined;
        try {
          result = ((await res.json()) as { status?: string }).status;
        } catch {
          result = undefined;
        }
        return { status: res.status, result };
      }
      const code = await errorCode(res);
      if (res.status !== 429 && res.status < 500) {
        deps.log("ERROR", "ingest rejected the batch", {
          status: res.status,
          error: code,
          batchId,
        });
        throw new PermanentSendError(`HTTP ${res.status}`);
      }
      retryable = `HTTP ${res.status}`;
    } catch (err) {
      if (err instanceof PermanentSendError) throw err;
      retryable = err instanceof Error ? err.name : "network";
    }
    if (attempt >= BACKOFF_MS.length) {
      deps.log("ERROR", "ingest unreachable, giving up", {
        reason: retryable,
        batchId,
      });
      throw new Error(`send failed: ${retryable}`);
    }
    const delay = BACKOFF_MS[attempt]! * (0.5 + Math.random());
    deps.log("WARN", "ingest retry", {
      reason: retryable,
      attempt: attempt + 1,
      batchId,
    });
    await deps.sleep(delay);
  }
}
