// FEAT-006 verification helper (no browser available in the agent session).
// Signs in as a seed user with @supabase/ssr cookies, then GETs pages and
// calls server actions over HTTP the way the browser does (Next-Action header).
// Usage (repo root, dev server running):
//   npx tsx .agents/tasks/jira-clone/evidence/feat-006/ui-driver.ts get <path> [needle...]
//   npx tsx .agents/tasks/jira-clone/evidence/feat-006/ui-driver.ts action <page path> <exportName> '<json args>'
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createServerClient } from "@supabase/ssr";

const ROOT = resolve(import.meta.dirname, "../../../../..");
const BASE = "http://localhost:3000";
const EMAIL = process.env.UI_EMAIL ?? "owner@demo.local";
const PASSWORD = "Demo1234!"; // local seed password (supabase/seed.sql)

function env(name: string): string {
  const line = readFileSync(resolve(ROOT, ".env.local"), "utf8")
    .split(/\r?\n/)
    .find((l) => l.startsWith(`${name}=`));
  return (line ?? "").slice(name.length + 1).replace(/^["']|["']$/g, "");
}

async function login(): Promise<string> {
  const jar = new Map<string, string>();
  const supabase = createServerClient(
    env("NEXT_PUBLIC_SUPABASE_URL"),
    env("NEXT_PUBLIC_SUPABASE_ANON_KEY"),
    {
      cookies: {
        getAll: () => [...jar].map(([name, value]) => ({ name, value })),
        setAll: (list) => {
          for (const { name, value } of list) jar.set(name, value);
        },
      },
    },
  );
  const { error } = await supabase.auth.signInWithPassword({
    email: EMAIL,
    password: PASSWORD,
  });
  if (error) throw error;
  return [...jar].map(([n, v]) => `${n}=${v}`).join("; ");
}

/** The action id of `exportName` from the dev server-reference manifest. */
function actionId(exportName: string): string {
  const manifest = JSON.parse(
    readFileSync(
      resolve(ROOT, ".next/dev/server/server-reference-manifest.json"),
      "utf8",
    ),
  ) as { node: Record<string, { exportedName?: string; filename?: string }> };
  const hit = Object.entries(manifest.node).find(
    ([, v]) =>
      v.exportedName === exportName &&
      (v.filename ?? "").includes("actions/integrations"),
  );
  if (!hit) throw new Error(`action ${exportName} not in manifest`);
  return hit[0];
}

async function main() {
  const [cmd, path, ...rest] = process.argv.slice(2);
  const cookie = await login();
  if (cmd === "get" && path) {
    const res = await fetch(`${BASE}${path}`, {
      headers: { cookie },
      redirect: "manual",
    });
    const html = await res.text();
    console.log(`GET ${path} -> ${res.status} (${html.length} bytes)`);
    for (const needle of rest) {
      const count = html.split(needle).length - 1;
      console.log(`  ${count > 0 ? "FOUND" : "MISSING"} x${count}  ${needle}`);
    }
    return;
  }
  if (cmd === "action" && path && rest[0]) {
    const id = actionId(rest[0]);
    const res = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: {
        cookie,
        "next-action": id,
        accept: "text/x-component",
        "content-type": "text/plain;charset=UTF-8",
      },
      // UI_ARGS env var: PowerShell 5.1 strips quotes from native arguments.
      body: JSON.stringify([JSON.parse(process.env.UI_ARGS ?? rest[1] ?? "{}")]),
    });
    const text = await res.text();
    const line = text.split("\n").find((l) => l.startsWith("1:")) ?? text;
    console.log(`ACTION ${rest[0]} -> ${res.status} ${line.slice(0, 1500)}`);
    return;
  }
  throw new Error("usage: get <path> [needle...] | action <path> <exportName> <json>");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
