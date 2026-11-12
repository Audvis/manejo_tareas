// Final gate AC 16 check: with the OPS board open (owner@demo.local), a
// ticket created by a signed webhook (logs python_traceback) and one created
// over MCP (mcp-walkthrough.ts) appear without a reload.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const REPO = "c:/Users/USER/Documents/Madad_Solutions/Repositorios/manejo_tareas";
const SHOTS = process.env.SHOTS_DIR;
mkdirSync(SHOTS, { recursive: true });
const sql = (q) =>
  execFileSync("docker", ["exec", "supabase_db_manejo_tareas", "psql", "-U", "postgres", "-tAc", q], { encoding: "utf8" }).trim();
const run = (args) => execFileSync("npx.cmd", args, { cwd: REPO, encoding: "utf8", shell: true });
const results = [];
const record = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` :: ${detail}` : ""}`);
};

const browser = await chromium.launch({ channel: "msedge", headless: true });
const p = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
p.setDefaultNavigationTimeout(120000);
await p.goto("http://localhost:3000/es/login?next=%2Fes%2Fdemo%2Fprojects%2FOPS%2Fboard");
await p.locator('input[name="email"]').first().fill("owner@demo.local");
await p.locator('input[name="password"]').fill("Demo1234!");
await p.getByTestId("login-submit").click();
await p.waitForURL(/\/es\/demo\/projects\/OPS\/board/, { timeout: 60000 });
await p.getByText("OPS-7").first().waitFor({ timeout: 60000 });
await p.waitForTimeout(3000); // let the Realtime channel subscribe

async function expectCard(label, trigger) {
  const before = Number(sql("select coalesce(max(number),0) from public.tickets t join public.projects p on p.id=t.project_id where p.key='OPS'"));
  const t0 = Date.now();
  const out = trigger();
  const key = `OPS-${before + 1}`;
  const created = sql(`select count(*) from public.ticket_cards where key='${key}'`);
  try {
    await p.locator(`text=/^${key}$/`).first().waitFor({ timeout: 15000 });
    record(`${label}: ${key} appears on the open board without reload`, created === "1", `${Date.now() - t0} ms after the trigger started (includes the CLI run); ${out.trim().split("\n").pop().slice(0, 160)}`);
  } catch {
    record(`${label}: ${key} appears on the open board without reload`, false, `not visible after 15 s; db rows=${created}`);
  }
}

await expectCard("webhook (CloudWatch Logs python_traceback)", () =>
  run(["tsx", "scripts/send-test-event.ts", "logs", "python_traceback"]));
await expectCard("MCP create_ticket", () =>
  run(["tsx", ".agents/tasks/jira-clone/evidence/final/mcp-walkthrough.ts"]));
await p.screenshot({ path: `${SHOTS}/10-board-realtime-webhook-mcp.png` });
await browser.close();
writeFileSync(`${SHOTS}/realtime-results.json`, JSON.stringify(results, null, 2));
process.exit(results.every((r) => r.ok) ? 0 : 1);
