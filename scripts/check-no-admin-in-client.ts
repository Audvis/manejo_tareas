// AC 54 / design §2.2, §15 step 7: after `npm run build`, scan the browser
// bundles in .next/static for the service-role key value and for the admin
// module path. Exit 1 on any hit (or when there is nothing to scan).
// Usage: npm run check:no-admin-in-client (reads SUPABASE_SERVICE_ROLE_KEY
// from the environment or .env.local).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const STATIC_DIR = join(ROOT, ".next", "static");
const MODULE_PATH = "lib/supabase/admin";

function loadEnvFile(): void {
  const file = join(ROOT, ".env.local");
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (match && process.env[match[1]!] === undefined) {
      process.env[match[1]!] = match[2]!.replace(/^["']|["']$/g, "");
    }
  }
}

function* files(dir: string): Generator<string> {
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) yield* files(path);
    else yield path;
  }
}

function main(): number {
  loadEnvFile();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!key) {
    console.error("SUPABASE_SERVICE_ROLE_KEY is not set (.env.local).");
    return 1;
  }
  if (!existsSync(STATIC_DIR)) {
    console.error(".next/static not found. Run `npm run build` first.");
    return 1;
  }

  const needles = [
    { label: "service-role key value", value: key },
    { label: `module path '${MODULE_PATH}'`, value: MODULE_PATH },
  ];
  let scanned = 0;
  const hits: string[] = [];
  for (const file of files(STATIC_DIR)) {
    scanned++;
    const text = readFileSync(file, "latin1");
    for (const needle of needles) {
      if (text.includes(needle.value)) {
        hits.push(`${relative(ROOT, file)}: ${needle.label}`);
      }
    }
  }

  if (scanned === 0) {
    console.error(".next/static is empty. Run `npm run build` first.");
    return 1;
  }
  if (hits.length > 0) {
    console.error(`FAIL: found server-only secrets in client bundles:`);
    for (const hit of hits) console.error(`  ${hit}`);
    return 1;
  }
  console.log(
    `check:no-admin-in-client passed: ${scanned} files in .next/static, no service-role key and no '${MODULE_PATH}'.`,
  );
  return 0;
}

process.exit(main());
