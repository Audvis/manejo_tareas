// design §8.1 / §16: run the cron safety net locally.
// Usage: npm run cron:process-pending [-- --url http://localhost:3000]
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

function loadEnvFile(): void {
  const file = resolve(import.meta.dirname, "..", ".env.local");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (match && process.env[match[1]!] === undefined) {
      process.env[match[1]!] = match[2]!.replace(/^["']|["']$/g, "");
    }
  }
}

async function main(): Promise<number> {
  loadEnvFile();
  const i = process.argv.indexOf("--url");
  const base =
    (i >= 0 ? process.argv[i + 1] : undefined) ?? "http://localhost:3000";
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error("CRON_SECRET is not set (.env.local).");
    return 1;
  }
  const res = await fetch(`${base}/api/cron/process-pending`, {
    method: "POST",
    headers: { Authorization: `Bearer ${secret}` },
  });
  console.log(res.status, JSON.stringify(await res.json(), null, 2));
  return res.ok ? 0 : 1;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    console.error(err);
    process.exit(1);
  },
);
