// PERF-1 / design §16: inserts 1,000 tickets into the Demo LOAD project with
// the service-role key from .env.local, through create_ticket with an explicit
// actor (p_actor_id = ana@demo.local), so the numbering and activity triggers
// run exactly as for UI and MCP writes.
// Usage: npm run seed:bulk [-- --count 1000] (needs the local Supabase stack).
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import type { Database } from "../src/lib/supabase/database.types";

const DEMO_ORG_ID = "10000000-0000-4000-8000-000000000001";
const LOAD_PROJECT_ID = "20000000-0000-4000-8000-000000000003";
const ACTOR_EMAIL = "ana@demo.local";
const PARALLEL = 10;

const TYPES = ["bug", "task", "story"] as const;
const PRIORITIES = ["lowest", "low", "medium", "high", "highest"] as const;
// Weighted towards open columns, like a real backlog.
const STATUS_MIX = [
  "todo",
  "todo",
  "todo",
  "in_progress",
  "in_progress",
  "in_review",
  "done",
  "done",
] as const;
const SUBJECTS = [
  "Revisar timeout en el checkout",
  "Actualizar dependencias del worker",
  "Paginar el listado de pedidos",
  "Agregar métricas de latencia",
  "Corregir zona horaria en reportes",
  "Documentar el endpoint de pagos",
  "Optimizar consulta de inventario",
  "Reintentar webhooks fallidos",
];
const LABELS = ["backend", "frontend", "infra", "perf", "deuda-tecnica"];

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

function argCount(): number {
  const i = process.argv.indexOf("--count");
  const n = i >= 0 ? Number(process.argv[i + 1]) : 1000;
  if (!Number.isInteger(n) || n < 1 || n > 10_000) {
    throw new Error("--count must be an integer between 1 and 10000");
  }
  return n;
}

async function main() {
  loadEnvFile();
  const count = argCount();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required (.env.local)",
    );
  }
  const db = createClient<Database>(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: actor, error: actorError } = await db
    .from("profiles")
    .select("id")
    .eq("email", ACTOR_EMAIL)
    .single();
  if (actorError) throw new Error(`actor lookup failed: ${actorError.message}`);

  const { data: statuses, error: statusError } = await db
    .from("project_statuses")
    .select("id, key")
    .eq("project_id", LOAD_PROJECT_ID);
  if (statusError) throw new Error(`statuses failed: ${statusError.message}`);

  // Ranks per column, after the current bottom card of each.
  const plan = Array.from({ length: count }, (_, i) => ({
    i,
    status: STATUS_MIX[i % STATUS_MIX.length]!,
  }));
  const ranks = new Map<number, string>();
  for (const status of statuses) {
    const items = plan.filter((p) => p.status === status.key);
    if (items.length === 0) continue;
    const { data: last } = await db
      .from("tickets")
      .select("rank")
      .eq("project_id", LOAD_PROJECT_ID)
      .eq("status_id", status.id)
      .order("rank", { ascending: false })
      .limit(1)
      .maybeSingle();
    const start = generateKeyBetween(last?.rank ?? null, null);
    const keys = [
      start,
      ...generateNKeysBetween(start, null, items.length - 1),
    ];
    items.forEach((p, k) => ranks.set(p.i, keys[k]!));
  }

  const started = Date.now();
  let created = 0;
  for (let offset = 0; offset < plan.length; offset += PARALLEL) {
    const batch = plan.slice(offset, offset + PARALLEL);
    const results = await Promise.all(
      batch.map((p) =>
        db.rpc("create_ticket", {
          p_org_id: DEMO_ORG_ID,
          p_project_id: LOAD_PROJECT_ID,
          p_type: TYPES[p.i % TYPES.length]!,
          p_title: `${SUBJECTS[p.i % SUBJECTS.length]} #${p.i + 1}`,
          p_description: null as unknown as string,
          p_priority: PRIORITIES[(p.i * 7) % PRIORITIES.length]!,
          p_assignee_id: (p.i % 3 === 0 ? actor.id : null) as string,
          p_parent_id: null as unknown as string,
          p_due_date: null as unknown as string,
          p_labels: [LABELS[p.i % LABELS.length]!],
          p_rank: ranks.get(p.i)!,
          p_source: "manual",
          p_actor_id: actor.id,
          p_status_key: p.status,
        }),
      ),
    );
    for (const r of results) {
      if (r.error) throw new Error(`create_ticket failed: ${r.error.message}`);
    }
    created += results.length;
    if (created % 200 === 0 || created === count) {
      console.log(`created ${created}/${count}`);
    }
  }
  console.log(
    `seed:bulk done: ${created} tickets in LOAD as ${ACTOR_EMAIL} in ${Date.now() - started} ms`,
  );
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
