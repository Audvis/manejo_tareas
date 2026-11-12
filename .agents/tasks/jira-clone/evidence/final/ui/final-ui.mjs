// Final gate UI check (not part of the repo). Drives installed Edge via
// playwright-core: login, board, list with filters, ticket detail, settings,
// ES/EN switch with persistence. Screenshots go to SHOTS_DIR.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = "http://localhost:3000";
const SHOTS = process.env.SHOTS_DIR;
mkdirSync(SHOTS, { recursive: true });
const sql = (q) =>
  execFileSync("docker", ["exec", "supabase_db_manejo_tareas", "psql", "-U", "postgres", "-tAc", q], { encoding: "utf8" }).trim();
const results = [];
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

const browser = await chromium.launch({ channel: "msedge", headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const p = await context.newPage();
p.setDefaultNavigationTimeout(120000);
const consoleErrors = [];
p.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text().slice(0, 300)));
const shot = (n) => p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: false });
const body = () => p.locator("body").innerText();
const lang = () => p.locator("html").getAttribute("lang");

await check("first visit renders Spanish login", async () => {
  await p.goto(`${BASE}/`);
  await p.waitForURL(/\/es\/login/);
  assert((await lang()) === "es", `lang=${await lang()}`);
  await shot("01-login-es");
  return p.url();
});

await check("protected URL redirects to login and returns after sign-in (owner@demo.local)", async () => {
  await p.goto(`${BASE}/es/demo/projects/OPS/board`);
  await p.waitForURL(/\/es\/login\?next=/);
  await p.locator('input[name="email"]').first().fill("owner@demo.local");
  await p.locator('input[name="password"]').fill("Demo1234!");
  await p.getByTestId("login-submit").click();
  await p.waitForURL(/\/es\/demo\/projects\/OPS\/board/, { timeout: 30000 });
  return p.url();
});

await check("board renders the four status columns and seed cards (ES)", async () => {
  await p.getByText("OPS-7").first().waitFor({ timeout: 30000 });
  const t = await body();
  for (const s of ["Por hacer", "En curso", "En revisión", "Hecho"]) assert(t.toLowerCase().includes(s.toLowerCase()), `missing column ${s}`);
  await shot("02-board-es");
  const n = await p.locator("text=/^OPS-\\d+$/").count();
  return `${n} OPS card keys visible`;
});

await check("list with filters from URL matches SQL (type=bug&priority=high,highest)", async () => {
  await p.goto(`${BASE}/es/demo/projects/OPS/list?type=bug&priority=high,highest`);
  await p.getByRole("table").waitFor({ timeout: 30000 });
  const keys = (await p.locator("table tbody tr").allInnerTexts()).map((r) => /OPS-\d+/.exec(r)?.[0]).filter(Boolean).sort();
  const expected = sql(
    "select string_agg(c.key, ',' order by c.key) from public.ticket_cards c join public.projects p on p.id=c.project_id where p.key='OPS' and c.type='bug' and c.priority in ('high','highest')",
  ).split(",").sort();
  assert(JSON.stringify(keys) === JSON.stringify(expected), `ui=${keys} sql=${expected}`);
  await shot("03-list-filters-es");
  return `rows ${keys.join(",")}`;
});

await check("ticket detail OPS-7 shows fields and error context (ES)", async () => {
  await p.goto(`${BASE}/es/demo/browse/OPS-7`);
  await p.getByText("Contexto del error").first().waitFor({ timeout: 30000 });
  const t = await body();
  assert(t.includes("OPS-7"), "no key");
  assert(t.includes("[Filtered]") || t.includes("Filtered"), "no masked header");
  await shot("04-detail-OPS-7-es");
  return "error context panel visible, Authorization/Cookie masked";
});

for (const [tab, label] of [["general", "General"], ["members", "Miembros"], ["tokens", "Tokens de API"], ["integrations", "Integraciones"]]) {
  await check(`settings/${tab} renders (ES)`, async () => {
    await p.goto(`${BASE}/es/demo/settings/${tab}`);
    await p.getByText("Configuración").first().waitFor({ timeout: 30000 });
    const t = await body();
    assert(t.includes(label), `no ${label}`);
    assert(!t.includes("Página no encontrada"), "not found");
    await shot(`05-settings-${tab}-es`);
  });
}

await check("ES→EN switcher on the board keeps the path and translates the UI", async () => {
  await p.goto(`${BASE}/es/demo/projects/OPS/board`);
  await p.getByText("OPS-7").first().waitFor({ timeout: 30000 });
  await p.getByTestId("locale-switcher").first().click();
  await p.locator('[role="menuitemradio"][lang="en"]').click();
  await p.waitForURL(/\/en\/demo\/projects\/OPS\/board/, { timeout: 30000 });
  await p.getByText("OPS-7").first().waitFor({ timeout: 30000 });
  assert((await lang()) === "en", `lang=${await lang()}`);
  const t = (await body()).toLowerCase();
  for (const s of ["to do", "in progress", "in review", "done"]) assert(t.includes(s), `missing ${s}`);
  assert(!t.includes("por hacer"), "spanish column still visible");
  await shot("06-board-en");
  return p.url();
});

await check("EN persists across reload and on / (cookie + profile)", async () => {
  await p.reload();
  assert((await lang()) === "en", "lost after reload");
  await p.goto(`${BASE}/`);
  await p.waitForLoadState("networkidle");
  assert(/\/en\//.test(p.url()), `root went to ${p.url()}`);
  return `profile locale=${sql("select locale from public.profiles where email='owner@demo.local'")}`;
});

await check("list, detail and settings render in English", async () => {
  await p.goto(`${BASE}/en/demo/projects/OPS/list?type=bug&priority=high,highest`);
  await p.getByRole("table").waitFor({ timeout: 30000 });
  await shot("07-list-filters-en");
  await p.goto(`${BASE}/en/demo/browse/OPS-7`);
  await p.getByText("Error context").first().waitFor({ timeout: 30000 });
  await shot("08-detail-OPS-7-en");
  await p.goto(`${BASE}/en/demo/settings/integrations`);
  await p.getByText("Settings").first().waitFor({ timeout: 30000 });
  const t = await body();
  assert(t.includes("API tokens") && t.includes("Integrations"), "settings tabs not English");
  await shot("09-settings-integrations-en");
});

await check("EN→ES switch back", async () => {
  await p.getByTestId("locale-switcher").first().click();
  await p.locator('[role="menuitemradio"][lang="es"]').click();
  await p.waitForURL(/\/es\/demo\/settings\/integrations/, { timeout: 30000 });
  assert((await lang()) === "es", "not es");
  return `profile locale=${sql("select locale from public.profiles where email='owner@demo.local'")}`;
});

await browser.close();
writeFileSync(`${SHOTS}/results.json`, JSON.stringify({ results, consoleErrors }, null, 2));
console.log(`console errors: ${consoleErrors.length}`);
for (const e of consoleErrors) console.log(`  ${e}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
