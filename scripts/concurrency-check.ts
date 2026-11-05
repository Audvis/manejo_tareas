// AC 11 / design §15 step 6: 50 parallel create_ticket calls as a member
// (ana@demo.local, anon key + user JWT, so RLS applies) into the empty LOAD
// project. Pass: 50 distinct numbers and max - min = 49.
// Usage: npm run check:concurrency (needs the local Supabase stack and .env.local).
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import type { Database } from "../src/lib/supabase/database.types";

const DEMO_ORG_ID = "10000000-0000-4000-8000-000000000001";
const LOAD_PROJECT_ID = "20000000-0000-4000-8000-000000000003";
const EMAIL = "ana@demo.local";
const PASSWORD = "Demo1234!"; // local seed only (supabase/seed.sql)
const PARALLEL = 50;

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

async function main() {
  loadEnvFile();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are required (.env.local)",
    );
  }

  const supabase = createClient<Database>(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { error: authError } = await supabase.auth.signInWithPassword({
    email: EMAIL,
    password: PASSWORD,
  });
  if (authError)
    throw new Error(`sign-in failed: ${authError.code ?? authError.message}`);

  const { data: initial, error: statusError } = await supabase
    .from("project_statuses")
    .select("id")
    .eq("project_id", LOAD_PROJECT_ID)
    .eq("is_initial", true)
    .single();
  if (statusError)
    throw new Error(`initial status lookup failed: ${statusError.message}`);
  const { data: last } = await supabase
    .from("tickets")
    .select("rank")
    .eq("project_id", LOAD_PROJECT_ID)
    .eq("status_id", initial.id)
    .order("rank", { ascending: false })
    .limit(1)
    .maybeSingle();
  const start = generateKeyBetween(last?.rank ?? null, null);
  const ranks = [start, ...generateNKeysBetween(start, null, PARALLEL - 1)];

  const runId = new Date().toISOString();
  const started = Date.now();
  const results = await Promise.all(
    ranks.map((rank, i) =>
      supabase.rpc("create_ticket", {
        p_org_id: DEMO_ORG_ID,
        p_project_id: LOAD_PROJECT_ID,
        p_type: "task",
        p_title: `Concurrency check ${runId} #${i + 1}`,
        p_description: null as unknown as string,
        p_priority: "medium",
        p_assignee_id: null as unknown as string,
        p_parent_id: null as unknown as string,
        p_due_date: null as unknown as string,
        p_labels: [],
        p_rank: rank,
        p_source: "manual",
        p_actor_id: null as unknown as string,
      }),
    ),
  );
  const elapsed = Date.now() - started;

  const failures = results.filter((r) => r.error);
  if (failures.length > 0) {
    console.error(`FAIL: ${failures.length}/${PARALLEL} calls failed`);
    for (const f of failures.slice(0, 5))
      console.error(`  ${f.error?.code} ${f.error?.message}`);
    process.exit(1);
  }

  const numbers = results
    .map((r) => (r.data as { number: number }).number)
    .sort((a, b) => a - b);
  const keys = results.map((r) => (r.data as { key: string }).key);
  const distinct = new Set(numbers).size;
  const min = numbers[0]!;
  const max = numbers[numbers.length - 1]!;
  console.log(`created ${numbers.length} tickets in ${elapsed} ms as ${EMAIL}`);
  console.log(
    `numbers ${min}..${max}, distinct ${distinct}, keys ${keys.length === new Set(keys).size ? "unique" : "DUPLICATED"}`,
  );

  if (distinct !== PARALLEL || max - min !== PARALLEL - 1) {
    console.error(
      `FAIL: expected ${PARALLEL} distinct sequential numbers (max - min = ${PARALLEL - 1})`,
    );
    process.exit(1);
  }
  console.log(
    `PASS: ${PARALLEL} unique sequential numbers (max - min = ${max - min})`,
  );
  await supabase.auth.signOut();
}

main().catch((err: unknown) => {
  console.error(`FAIL: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
