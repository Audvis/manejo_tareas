// Feature: subtasks UI check (not part of the app). Drives installed Edge via
// playwright-core (run from a temp folder that has it installed). Expects the
// MCP walkthrough to have run first (epic -> story -> 2 subtasks), passed as
// EPIC/STORY/STORY_SUB env vars. Screenshots go to SHOTS_DIR.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = "http://localhost:3000";
const SHOTS = process.env.SHOTS_DIR;
const { EPIC, STORY, STORY_SUB } = process.env;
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
p.setDefaultTimeout(30000);
const consoleErrors = [];
p.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text().slice(0, 300)));
const shot = (n) => p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: false });
const toastText = async (re) => {
  const toast = p.locator("[data-sonner-toast]").filter({ hasText: re }).first();
  await toast.waitFor({ timeout: 30000 });
  return toast.innerText();
};
const ticketBy = (title) =>
  sql(`select key || '|' || coalesce((select key from tickets x where x.id = t.parent_id), '-') || '|' || type from tickets t where title = '${title}' order by number desc limit 1`);

await check("login as owner@demo.local lands on the OPS board", async () => {
  await p.goto(`${BASE}/es/demo/projects/OPS/board`);
  await p.waitForURL(/\/es\/login\?next=/);
  await p.locator('input[name="email"]').first().fill("owner@demo.local");
  await p.locator('input[name="password"]').fill("Demo1234!");
  await p.getByTestId("login-submit").click();
  await p.waitForURL(/\/es\/demo\/projects\/OPS\/board/, { timeout: 60000 });
  await p.getByTestId("card-OPS-10").waitFor();
  return p.url();
});

await check("board hides subtasks by default (ES)", async () => {
  const subtasks = sql("select string_agg(key, ',') from tickets where type = 'subtask' and project_id = '20000000-0000-4000-8000-000000000001'").split(",");
  for (const key of subtasks) assert((await p.getByTestId(`card-${key}`).count()) === 0, `${key} visible`);
  assert(!(await p.getByTestId("show-subtasks").isChecked()), "toggle checked");
  await shot("01-board-default-es");
  return `hidden: ${subtasks.join(",")}; toggle label "${await p.locator('label[for="show-subtasks"]').innerText()}"`;
});

await check("'Mostrar subtareas' reveals subtasks with their parent key, persisted in the URL", async () => {
  await p.getByTestId("show-subtasks").click();
  await p.waitForURL(/subtasks=1/);
  const card = p.getByTestId("card-OPS-14");
  await card.waitFor();
  const parent = await card.getByTestId("card-parent").innerText();
  assert(parent.includes("OPS-10"), `parent=${parent}`);
  await shot("02-board-subtasks-es");
  await p.reload();
  await p.getByTestId("card-OPS-14").waitFor();
  assert(await p.getByTestId("show-subtasks").isChecked(), "toggle lost after reload");
  return `${p.url()} OPS-14 shows ${parent.trim()}`;
});

let detailKey = "";
await check("parent detail OPS-10: progress and inline 'Agregar subtarea'", async () => {
  await p.goto(`${BASE}/es/demo/browse/OPS-10`);
  const progress = p.getByTestId("subtasks-progress");
  const before = await progress.innerText();
  assert(before === "1 de 2 hechas", `before=${before}`);
  await p.getByTestId("add-subtask").click();
  await p.getByTestId("subtask-title").fill("Subtarea creada desde el detalle");
  await p.getByTestId("subtask-submit").click();
  await toastText(/Subtarea OPS-\d+ creada/);
  await p.waitForFunction(() => document.querySelector('[data-testid="subtasks-progress"]')?.textContent === "1 de 3 hechas");
  const [key, parent, type] = ticketBy("Subtarea creada desde el detalle").split("|");
  detailKey = key;
  assert(parent === "OPS-10" && type === "subtask", `db ${key} parent=${parent} type=${type}`);
  await p.getByTestId(`subtask-${key}`).waitFor();
  await shot("03-parent-detail-progress-es");
  return `${before} -> 1 de 3 hechas; DB ${key} type=subtask parent=OPS-10`;
});

let dialogKey = "";
await check("create dialog: type subtask requires a bug/task/story parent and hides the epic picker", async () => {
  await p.goto(`${BASE}/es/demo/projects/OPS/board`);
  await p.getByTestId("create-ticket").click();
  await p.getByTestId("create-title").fill("Subtarea creada desde el diálogo");
  await p.getByTestId("create-type").click();
  await p.getByRole("option", { name: "Subtarea" }).click();
  assert((await p.getByTestId("epic-picker").count()) === 0, "epic picker visible");
  await p.getByTestId("parent-picker").waitFor();
  await p.getByTestId("create-ticket-submit").click();
  await p.getByText("Elige el ticket padre de la subtarea.").waitFor();
  await shot("04-dialog-parent-required-es");
  await p.getByTestId("parent-picker").click();
  const options = await p.locator('[data-testid^="parent-option-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid").replace("parent-option-", "")));
  const types = sql(`select string_agg(distinct type::text, ',') from tickets where key in (${options.map((k) => `'${k}'`).join(",")})`);
  assert(!types.includes("epic") && !types.includes("subtask"), `option types ${types}`);
  await shot("05-dialog-parent-options-es");
  await p.getByTestId("parent-option-OPS-3").click();
  await p.getByTestId("create-ticket-submit").click();
  await toastText(/Ticket OPS-\d+ creado/);
  const [key, parent, type] = ticketBy("Subtarea creada desde el diálogo").split("|");
  dialogKey = key;
  assert(parent === "OPS-3" && type === "subtask", `db ${key} parent=${parent} type=${type}`);
  return `validation shown without parent; ${options.length} options, types {${types}}; DB ${key} type=subtask parent=OPS-3`;
});

await check("subtask breadcrumb shows its parent (and the parent's epic)", async () => {
  await p.goto(`${BASE}/es/demo/browse/${detailKey}`);
  const parent = await p.getByTestId("breadcrumb-parent").innerText();
  assert(parent.includes("OPS-10"), `parent=${parent}`);
  assert((await p.getByTestId("breadcrumb-epic").count()) === 0, "unexpected epic");
  await p.goto(`${BASE}/es/demo/browse/${STORY_SUB}`);
  const epic = await p.getByTestId("breadcrumb-epic").innerText();
  const parent2 = await p.getByTestId("breadcrumb-parent").innerText();
  assert(epic.includes(EPIC) && parent2.includes(STORY), `epic=${epic} parent=${parent2}`);
  await shot("06-subtask-breadcrumb-es");
  const nav = (await p.locator('[data-testid="ticket-detail"] nav').innerText()).replace(/\s+/g, " ");
  return `${detailKey}: .../OPS-10/${detailKey}; ${STORY_SUB}: ${nav}`;
});

await check("detail status field: closing OPS-10 with open subtasks warns and succeeds", async () => {
  await p.goto(`${BASE}/es/demo/browse/OPS-10`);
  await p.getByTestId("field-status").click();
  await p.getByTestId("status-option-done").click();
  const text = await toastText(/se cerró con/);
  assert(text.includes("OPS-10 se cerró con 2 subtareas abiertas"), text);
  await p.waitForFunction(() => true);
  const cat = sql("select status_category from tickets where key = 'OPS-10'");
  assert(cat === "done", `db=${cat}`);
  await shot("07-detail-close-warning-es");
  return `toast "${text.trim()}"; DB status_category=${cat}`;
});

await check("board drag to Hecho: OPS-3 with an open subtask warns and succeeds", async () => {
  await p.goto(`${BASE}/es/demo/projects/OPS/board`);
  const card = p.getByTestId("card-OPS-3");
  await card.waitFor();
  const from = await card.boundingBox();
  const to = await p.getByTestId("column-done").boundingBox();
  await p.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await p.mouse.down();
  await p.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2, { steps: 5 });
  await p.mouse.move(to.x + to.width / 2, to.y + 120, { steps: 25 });
  await p.mouse.up();
  const text = await toastText(/se cerró con/);
  assert(text.includes("OPS-3 se cerró con 1 subtarea abierta"), text);
  await p.getByTestId("column-done").getByTestId("card-OPS-3").waitFor();
  const cat = sql("select status_category from tickets where key = 'OPS-3'");
  assert(cat === "done", `db=${cat}`);
  await shot("08-board-drag-close-warning-es");
  return `toast "${text.trim()}"; DB status_category=${cat}`;
});

const listKeys = async () =>
  (await p.locator("table tbody tr").allInnerTexts()).map((r) => /OPS-\d+/.exec(r)?.[0]).filter(Boolean).sort();

await check("list hides subtasks by default and type=subtask lists only subtasks (matches SQL)", async () => {
  await p.goto(`${BASE}/es/demo/projects/OPS/list`);
  await p.getByRole("table").waitFor();
  const subs = sql("select string_agg(key, ',' order by key) from tickets where type = 'subtask' and project_id = '20000000-0000-4000-8000-000000000001'").split(",").sort();
  const all = await listKeys();
  assert(!all.some((k) => subs.includes(k)), `subtasks in default list: ${all.filter((k) => subs.includes(k))}`);
  await p.goto(`${BASE}/es/demo/projects/OPS/list?type=subtask`);
  await p.getByRole("table").waitFor();
  const only = await listKeys();
  assert(JSON.stringify(only) === JSON.stringify(subs), `ui=${only} sql=${subs}`);
  await shot("09-list-type-subtask-es");
  return `default: ${all.length} rows, no subtasks; type=subtask: ${only.join(",")}`;
});

await check("EN: board toggle, card parent key, detail section and delete text", async () => {
  await p.goto(`${BASE}/en/demo/projects/OPS/board?subtasks=1`);
  await p.getByTestId("card-OPS-14").waitFor();
  const label = await p.locator('label[for="show-subtasks"]').innerText();
  assert(label === "Show subtasks", label);
  await shot("10-board-subtasks-en");
  await p.goto(`${BASE}/en/demo/browse/${STORY}`);
  const title = await p.getByTestId("subtasks").locator("h2").innerText();
  const progress = await p.getByTestId("subtasks-progress").innerText();
  assert(title === "Subtasks" && progress === "0 of 2 done", `${title} / ${progress}`);
  await p.getByTestId("delete-ticket").click();
  const dialog = p.getByRole("alertdialog");
  await dialog.waitFor();
  const text = await dialog.innerText();
  assert(text.includes("Its subtasks, comments"), text);
  await shot("11-detail-delete-confirm-en");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await shot("12-detail-subtasks-en");
  return `"${label}", "${title}" "${progress}", delete dialog mentions subtasks`;
});

await check("ES delete confirmation mentions subtasks", async () => {
  await p.goto(`${BASE}/es/demo/browse/${STORY}`);
  await p.getByTestId("delete-ticket").click();
  const dialog = p.getByRole("alertdialog");
  const text = await dialog.innerText();
  assert(text.includes("Se eliminarán sus subtareas"), text);
  await dialog.getByRole("button", { name: "Cancelar" }).click();
});

await browser.close();
writeFileSync(`${SHOTS}/results.json`, JSON.stringify({ results, consoleErrors }, null, 2));
console.log(`console errors: ${consoleErrors.length}`);
for (const e of consoleErrors) console.log(`  ${e}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
