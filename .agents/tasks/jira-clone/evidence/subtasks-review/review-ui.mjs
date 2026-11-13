// Subtasks review fixes, UI check (not part of the app). Drives installed
// Edge via playwright-core (run from a temp folder that has it installed).
// Checks: the close warning shows once when a parent with open subtasks is
// dragged into Done, not again on a reorder within Done (review #2); the
// detail Status field follows the same rule; the parent picker keeps an old
// current parent and finds older parents through the server search (#3); the
// list toggle follows type=subtask (#7); the delete text per type (#5).
// Expects a fresh `supabase db reset` seed (OPS-10 in progress with one open
// subtask) plus the MCP review run (its story is done with one open subtask).
// Screenshots go to SHOTS_DIR.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = "http://localhost:3000";
const SHOTS = process.env.SHOTS_DIR;
const OPS = "20000000-0000-4000-8000-000000000001";
const BULK = 320;
// The story the MCP review run closed (mcp-review.ts).
const PARENT = execFileSync("docker", ["exec", "supabase_db_manejo_tareas", "psql", "-U", "postgres", "-tAc",
  "select key from tickets where title = 'Review: parent for done->done' order by number desc limit 1"], { encoding: "utf8" }).trim();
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

// Every close-warning toast that ever appears on the page, with a timestamp.
await context.addInitScript(() => {
  window.__closeToasts = [];
  const seen = new WeakSet();
  new MutationObserver(() => {
    for (const el of document.querySelectorAll("[data-sonner-toast]")) {
      if (seen.has(el)) continue;
      const text = el.textContent ?? "";
      if (/se cerró con|was closed with/.test(text)) {
        seen.add(el);
        window.__closeToasts.push({ at: Date.now(), text });
      }
    }
  }).observe(document, { childList: true, subtree: true, characterData: true });
});
const closeToasts = () => p.evaluate(() => window.__closeToasts.map((t) => t.text));

async function drag(fromLocator, toPoint) {
  const from = await fromLocator.boundingBox();
  await p.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await p.mouse.down();
  await p.mouse.move(from.x + from.width / 2 + 10, from.y + from.height / 2, { steps: 5 });
  await p.mouse.move(toPoint.x, toPoint.y, { steps: 25 });
  await p.mouse.up();
}
const rankOf = (key) => sql(`select rank from tickets where key = '${key}'`);
const waitFor = async (fn, ms = 15000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await p.waitForTimeout(250);
  }
  return false;
};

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

await check("board drag: OPS-10 (1 open subtask) into Hecho warns exactly once", async () => {
  const before = sql("select status_category || '|' || (select count(*) from tickets c where c.parent_id = t.id and c.type = 'subtask' and c.status_category <> 'done') from tickets t where key = 'OPS-10'");
  assert(before === "in_progress|1", `precondition ${before}`);
  const done = await p.getByTestId("column-done").boundingBox();
  await drag(p.getByTestId("card-OPS-10"), { x: done.x + done.width / 2, y: done.y + 120 });
  await p.getByTestId("column-done").getByTestId("card-OPS-10").waitFor();
  assert(await waitFor(() => sql("select status_category from tickets where key = 'OPS-10'") === "done"), "not done in DB");
  await p.waitForTimeout(3000);
  const toasts = await closeToasts();
  assert(toasts.length === 1, `toasts=${JSON.stringify(toasts)}`);
  assert(toasts[0].includes("OPS-10 se cerró con 1 subtarea abierta"), toasts[0]);
  await shot("01-board-close-warns-once-es");
  return `toasts=${toasts.length} "${toasts[0].trim()}"; DB status_category=done`;
});

await check("board reorder within Hecho: OPS-10 moves, no new warning", async () => {
  // Let the first toast go away so a new one would be obvious in the shot too.
  await p.locator("[data-sonner-toast]").first().waitFor({ state: "detached", timeout: 20000 }).catch(() => {});
  const column = p.getByTestId("column-done");
  const keys = await column.locator('[data-testid^="card-"]').evaluateAll((els) =>
    els.map((e) => e.getAttribute("data-testid").replace("card-", "")).filter((k) => /^[A-Z]+-\d+$/.test(k)),
  );
  const others = keys.filter((k) => k !== "OPS-10");
  assert(others.length > 0, `done column ${keys}`);
  const first = keys[0] === "OPS-10";
  const target = column.getByTestId(`card-${first ? others[others.length - 1] : others[0]}`);
  const box = await target.boundingBox();
  const rankBefore = rankOf("OPS-10");
  await drag(column.getByTestId("card-OPS-10"), { x: box.x + box.width / 2, y: first ? box.y + box.height - 4 : box.y + 4 });
  assert(await waitFor(() => rankOf("OPS-10") !== rankBefore), "rank unchanged: the reorder did not reach the server");
  await p.waitForTimeout(3000);
  const toasts = await closeToasts();
  assert(toasts.length === 1, `new warning on reorder: ${JSON.stringify(toasts)}`);
  const after = await column.locator('[data-testid^="card-"]').evaluateAll((els) =>
    els.map((e) => e.getAttribute("data-testid").replace("card-", "")).filter((k) => /^[A-Z]+-\d+$/.test(k)),
  );
  assert(sql("select status_category from tickets where key = 'OPS-10'") === "done", "left done");
  await shot("02-board-reorder-done-no-warning-es");
  return `done order ${keys.join(",")} -> ${after.join(",")}; rank ${rankBefore} -> ${rankOf("OPS-10")}; warnings still ${toasts.length}`;
});

await check(`detail Status: done -> en curso does not warn, en curso -> hecho warns once (${PARENT})`, async () => {
  const category = () => sql(`select status_category from tickets where key = '${PARENT}'`);
  assert(category() === "done", `precondition ${PARENT} ${category()}`);
  await p.goto(`${BASE}/es/demo/browse/${PARENT}`);
  await p.evaluate(() => (window.__closeToasts = []));
  await p.getByTestId("field-status").click();
  await p.getByTestId("status-option-in_progress").click();
  assert(await waitFor(() => category() === "in_progress"), "not reopened");
  await p.waitForTimeout(2500);
  assert((await closeToasts()).length === 0, "warned on reopen");
  await p.getByTestId("field-status").click();
  await p.getByTestId("status-option-done").click();
  assert(await waitFor(() => category() === "done"), "not closed");
  await p.waitForTimeout(2500);
  const toasts = await closeToasts();
  assert(toasts.length === 1 && toasts[0].includes(`${PARENT} se cerró con 1 subtarea abierta`), JSON.stringify(toasts));
  await shot("03-detail-close-warns-once-es");
  return `reopen: 0 warnings; close: "${toasts[0].trim()}"`;
});

let bulkInserted = false;
await check(`parent picker: after ${BULK} newer tasks, OPS-13 still shows its parent OPS-10 and search finds old OPS-3`, async () => {
  sql(`insert into public.tickets (organization_id, project_id, type, title, reporter_id, rank)
       select '10000000-0000-4000-8000-000000000001', '${OPS}', 'task', 'Bulk review ' || g,
              '00000000-0000-4000-8000-000000000001', 'c' || lpad(g::text, 3, '0')
         from generate_series(1, ${BULK}) g`);
  bulkInserted = true;
  const newer = Number(sql(`select count(*) from tickets where project_id = '${OPS}' and type in ('bug','task','story') and number > (select number from tickets where key = 'OPS-10')`));
  assert(newer > 300, `only ${newer} newer parents`);
  await p.goto(`${BASE}/es/demo/browse/OPS-13`);
  const field = p.getByTestId("parent-picker");
  const shown = (await field.innerText()).replace(/\s+/g, " ").trim();
  assert(shown.includes("OPS-10"), `Parent field shows "${shown}"`);
  await field.click();
  const initial = await p.locator('[data-testid^="parent-option-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid").replace("parent-option-", "")));
  assert(!initial.includes("OPS-3"), "OPS-3 already in the preloaded options");
  await p.getByTestId("parent-search").fill("OPS-3");
  const option = p.getByTestId("parent-option-OPS-3");
  await option.waitFor();
  const found = await p.locator('[data-testid^="parent-option-"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-testid").replace("parent-option-", "")));
  await shot("04-parent-search-old-parent-es");
  await option.click();
  assert(await waitFor(() => sql("select (select key from tickets p where p.id = t.parent_id) from tickets t where key = 'OPS-13'") === "OPS-3"), "parent not saved");
  await p.reload();
  const after = (await p.getByTestId("parent-picker").innerText()).replace(/\s+/g, " ").trim();
  assert(after.includes("OPS-3"), `after reload "${after}"`);
  return `${newer} newer bug/task/story; field "${shown}"; preloaded ${initial.length} options without OPS-3; search "OPS-3" -> ${found.join(",")}; DB parent OPS-3; field after reload "${after}"`;
});

await check("parent picker search by title in the create dialog (subtask type)", async () => {
  await p.goto(`${BASE}/es/demo/projects/OPS/board`);
  await p.getByTestId("create-ticket").click();
  await p.getByTestId("create-title").fill("Subtarea con padre antiguo");
  await p.getByTestId("create-type").click();
  await p.getByRole("option", { name: "Subtarea" }).click();
  await p.getByTestId("parent-picker").click();
  const title = sql("select title from tickets where key = 'OPS-5'");
  await p.getByTestId("parent-search").fill(title.split(" ").slice(0, 2).join(" "));
  await p.getByTestId("parent-option-OPS-5").waitFor();
  await p.getByTestId("parent-option-OPS-5").click();
  const picked = (await p.getByTestId("parent-picker").innerText()).replace(/\s+/g, " ").trim();
  assert(picked.includes("OPS-5"), `picker shows "${picked}"`);
  await p.getByTestId("create-ticket-submit").click();
  await p.locator("[data-sonner-toast]").filter({ hasText: /Ticket OPS-\d+ creado/ }).first().waitFor();
  const row = sql("select key || '|' || type || '|' || (select key from tickets p where p.id = t.parent_id) from tickets t where title = 'Subtarea con padre antiguo'");
  assert(row.endsWith("|subtask|OPS-5"), row);
  return `searched "${title.split(" ").slice(0, 2).join(" ")}", picked OPS-5; DB ${row}`;
});

await check("list: type=subtask checks and locks 'Mostrar subtareas'; default unchecked", async () => {
  await p.goto(`${BASE}/es/demo/projects/OPS/list?type=subtask`);
  await p.getByRole("table").waitFor();
  const box = p.getByTestId("show-subtasks");
  assert(await box.isChecked(), "unchecked with type=subtask");
  assert(await box.isDisabled(), "not disabled with type=subtask");
  await shot("05-list-type-subtask-toggle-es");
  await p.goto(`${BASE}/es/demo/projects/OPS/list`);
  await p.getByRole("table").waitFor();
  assert(!(await p.getByTestId("show-subtasks").isChecked()), "checked by default");
  assert(!(await p.getByTestId("show-subtasks").isDisabled()), "disabled by default");
  return "type=subtask: checked+disabled; default: unchecked+enabled";
});

await check("delete text: story mentions subtasks, epic and subtask do not (ES and EN)", async () => {
  const texts = {};
  for (const [locale, key] of [["es", PARENT], ["es", "OPS-13"], ["en", PARENT], ["en", sql("select key from tickets where type = 'epic' and organization_id = '10000000-0000-4000-8000-000000000001' order by key limit 1")]]) {
    await p.goto(`${BASE}/${locale}/demo/browse/${key}`);
    await p.getByTestId("delete-ticket").click();
    const dialog = p.getByRole("alertdialog");
    await dialog.waitFor();
    texts[`${locale}:${key}`] = await dialog.locator("p").first().innerText();
    await dialog.getByRole("button", { name: locale === "es" ? "Cancelar" : "Cancel" }).click();
  }
  const entries = Object.entries(texts);
  assert(entries[0][1].includes("subtareas"), entries[0].join(" "));
  assert(!entries[1][1].includes("subtareas"), entries[1].join(" "));
  assert(entries[2][1].includes("subtasks"), entries[2].join(" "));
  assert(!entries[3][1].includes("subtasks"), entries[3].join(" "));
  return entries.map(([k, v]) => `${k}: "${v}"`).join(" | ");
});

if (bulkInserted) sql("delete from public.tickets where title like 'Bulk review %'");
await browser.close();
writeFileSync(`${SHOTS}/results.json`, JSON.stringify({ results, consoleErrors }, null, 2));
console.log(`console errors: ${consoleErrors.length}`);
for (const e of consoleErrors) console.log(`  ${e}`);
process.exit(results.every((r) => r.ok) ? 0 : 1);
