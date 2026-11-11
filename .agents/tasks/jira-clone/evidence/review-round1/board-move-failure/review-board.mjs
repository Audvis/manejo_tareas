// Review fix #4 live check (not part of the repo): a rejected moveTicket
// server action must revert the optimistic move, clear the pending state,
// and show the error toast. Drives installed Edge via playwright-core.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = "http://localhost:3000";
const SHOTS = process.env.SHOTS_DIR;
mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const consoleErrors = [];
const sql = (q) =>
  execFileSync("docker", ["exec", "supabase_db_manejo_tareas", "psql", "-U", "postgres", "-tAc", q], {
    encoding: "utf8",
  }).trim();
const status = (key) =>
  sql(`select s.key from tickets t join project_statuses s on s.id=t.status_id where t.key='${key}' and t.organization_id='10000000-0000-4000-8000-000000000001'`);
function record(name, ok, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` :: ${detail}` : ""}`);
}
async function check(name, fn) {
  try {
    record(name, true, (await fn()) ?? "");
  } catch (err) {
    record(name, false, err instanceof Error ? err.message.split("\n")[0] : String(err));
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m);
};
async function until(fn, timeout = 6000, step = 50) {
  const t0 = Date.now();
  for (;;) {
    if (await fn()) return Date.now() - t0;
    if (Date.now() - t0 > timeout) return -1;
    await sleep(step);
  }
}

const browser = await chromium.launch({ channel: "msedge", headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
page.on("console", (m) => {
  if (m.type() === "error") consoleErrors.push(m.text().slice(0, 300));
});
page.on("pageerror", (e) => consoleErrors.push(`pageerror ${e.message.slice(0, 300)}`));
await page.goto(`${BASE}/es/login`);
await page.locator('input[name="email"]').first().fill("owner@demo.local");
await page.locator('input[name="password"]').fill("Demo1234!");
await page.getByTestId("login-submit").click();
await page.waitForURL(/\/es\/(demo|acme)\//);
await page.goto(`${BASE}/es/demo/projects/OPS/board`);
await page.getByTestId("board").waitFor();
await sleep(2000);

const KEY = "OPS-5";
const from = status(KEY);
const to = from === "in_review" ? "todo" : "in_review";
const inColumn = (s) => page.getByTestId(`column-${s}`).getByTestId(`card-${KEY}`).count().then((n) => n > 0);
const pulsing = () =>
  page
    .getByTestId(`card-${KEY}`)
    .evaluate((el) => (el.closest("li") ?? el).className.includes("animate-pulse"))
    .catch(() => false);

// Every server action POST (Next-Action header) fails at the network level
// after 1 s, so the moveTicket promise rejects instead of resolving.
let aborted = 0;
await page.route("**/*", async (route) => {
  const req = route.request();
  if (req.method() === "POST" && req.headers()["next-action"]) {
    await sleep(1000);
    aborted++;
    return route.abort("failed");
  }
  return route.continue();
});

await check(`rejected move: ${KEY} ${from} -> ${to} shows the optimistic pending card first`, async () => {
  assert(await inColumn(from), `precondition: ${KEY} not in ${from}`);
  await page.getByTestId(`card-menu-${KEY}`).click();
  await page.getByTestId(`move-${KEY}-${to}`).click();
  const ms = await until(async () => (await inColumn(to)) && (await pulsing()), 900, 20);
  assert(ms >= 0, "optimistic pending card not seen in the target column");
  await page.screenshot({ path: `${SHOTS}/01-optimistic-pending.png` });
  return `pending card visible in ${to} after ${ms} ms`;
});

await check("rejected move: error toast in Spanish, card back in its column, pending cleared", async () => {
  const toast = page.locator("[data-sonner-toast]", { hasText: "No se pudo mover el ticket" });
  await toast.waitFor({ timeout: 5000 });
  const back = await until(() => inColumn(from), 3000);
  assert(back >= 0, `card not back in ${from}`);
  assert(!(await inColumn(to)), `card still in ${to}`);
  assert(!(await pulsing()), "card still pulsing (pending)");
  assert(aborted >= 1, "no server action was aborted");
  assert(status(KEY) === from, `DB changed to ${status(KEY)}`);
  await page.screenshot({ path: `${SHOTS}/02-reverted-with-toast.png` });
  return `toast "${(await toast.innerText()).trim()}"; ${KEY} back in ${from}; DB still ${from}; aborted actions: ${aborted}`;
});

await page.unroute("**/*");

await check("after the failure the same card moves normally (not stuck)", async () => {
  await page.getByTestId(`card-menu-${KEY}`).click();
  await page.getByTestId(`move-${KEY}-${to}`).click();
  const ms = await until(() => status(KEY) === to, 6000);
  assert(ms >= 0, `DB still ${status(KEY)}`);
  const settled = await until(async () => (await inColumn(to)) && !(await pulsing()), 4000);
  assert(settled >= 0, "card not settled in target column");
  await page.screenshot({ path: `${SHOTS}/03-retry-succeeds.png` });
  return `DB ${to} after ${ms} ms; card settled in ${to}`;
});

await check("restore: move the card back", async () => {
  await page.getByTestId(`card-menu-${KEY}`).click();
  await page.getByTestId(`move-${KEY}-${from}`).click();
  const ms = await until(() => status(KEY) === from, 6000);
  assert(ms >= 0, `DB still ${status(KEY)}`);
  return `DB back to ${from}`;
});

await browser.close();
writeFileSync(`${SHOTS}/results.json`, JSON.stringify({ results, consoleErrors }, null, 2));
console.log(`console errors: ${consoleErrors.length}`);
for (const e of consoleErrors) console.log(`  ${e}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
