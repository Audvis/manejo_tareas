// Round 2 finding #3 live check (not part of the repo): AC 21/22 after the
// storage.info() change in registerAttachment. Drives installed Edge via
// playwright-core as ana@demo.local on OPS-5.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = "http://localhost:3000";
const SHOTS = process.env.SHOTS_DIR;
mkdirSync(SHOTS, { recursive: true });
const envFile = readFileSync(`${process.env.REPO}/.env.local`, "utf8");
const envVar = (k) => new RegExp(`^${k}=(.*)$`, "m").exec(envFile)?.[1]?.trim().replace(/^["']|["']$/g, "");
const SUPA = envVar("NEXT_PUBLIC_SUPABASE_URL");
const ANON = envVar("NEXT_PUBLIC_SUPABASE_ANON_KEY") ?? envVar("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY");
const sql = (q) =>
  execFileSync("docker", ["exec", "supabase_db_manejo_tareas", "psql", "-U", "postgres", "-tAc", q], { encoding: "utf8" }).trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, ms = 15000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await fn().catch(() => false)) return Date.now() - start;
    await sleep(200);
  }
  return -1;
}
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

const stamp = Date.now();
const browser = await chromium.launch({ channel: "msedge", headless: true });
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const p = await context.newPage();
const consoleErrors = [];
p.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text().slice(0, 300)));
await p.goto(`${BASE}/es/login`);
await p.locator('input[name="email"]').first().fill("ana@demo.local");
await p.locator('input[name="password"]').fill("Demo1234!");
await p.getByTestId("login-submit").click();
await p.waitForURL(/\/(es|en)\/(demo|acme)/);
const toastText = (page) => page.locator("[data-sonner-toast]").allInnerTexts().then((t) => t.join(" | "));
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEklEQVR4nGP4z8CAFWEXHbQSACj/P8Fu7N9hAAAAAElFTkSuQmCC",
  "base64",
);
const name = `captura ${stamp}.png`;

await check("AC21 valid PNG upload registers with the stored size and previews inline", async () => {
  await p.goto(`${BASE}/es/demo/browse/OPS-5`);
  await p.waitForLoadState("networkidle");
  await p.getByTestId("attachment-input").setInputFiles({ name, mimeType: "image/png", buffer: png });
  const img = p.locator(`[data-testid="attachment-preview"][alt="${name}"]`);
  await img.waitFor({ timeout: 15000 });
  await until(() => img.evaluate((el) => el.complete && el.naturalWidth > 0), 8000);
  const w = await img.evaluate((el) => el.naturalWidth);
  assert(w === 8, `naturalWidth ${w}`);
  const row = sql(
    `select a.storage_path || '|' || a.size_bytes || '|' || (o.metadata->>'size') from attachments a join storage.objects o on o.bucket_id='attachments' and o.name=a.storage_path where a.file_name='${name}'`,
  );
  const [path, size, stored] = row.split("|");
  assert(path?.includes(`-captura_${stamp}.png`), row);
  assert(size === String(png.length) && stored === String(png.length), `size_bytes ${size}, object ${stored}, file ${png.length}`);
  await p.getByTestId("attachments").screenshot({ path: `${SHOTS}/01-upload-preview.png` });
  return `stored at ${path.split("/").slice(2).join("/")}, size_bytes=${size} = storage object size ${stored}, preview naturalWidth=${w}`;
});

await check("AC21 download opens a signed URL that serves the same bytes", async () => {
  const item = p.getByTestId("attachment").filter({ hasText: name });
  const [popup] = await Promise.all([
    context.waitForEvent("page", { timeout: 10000 }),
    item.getByRole("button", { name: new RegExp(`Descargar|Download`, "i") }).first().click(),
  ]);
  await popup.waitForLoadState("domcontentloaded").catch(() => undefined);
  const url = popup.url();
  await popup.close();
  assert(url.includes("/storage/v1/object/sign/attachments/") && url.includes("token="), url.slice(0, 120));
  const res = await fetch(url);
  const body = Buffer.from(await res.arrayBuffer());
  assert(res.status === 200 && body.equals(png), `status ${res.status}, ${body.length} bytes`);
  return `signed URL ${url.split("?")[0].split("/").slice(-1)[0]} -> 200, ${body.length} bytes identical`;
});

await check("AC22 26 MB file rejected in the UI, nothing stored", async () => {
  const before = sql(`select count(*) from storage.objects where bucket_id='attachments'`);
  const rowsBefore = sql(`select count(*) from attachments`);
  const big = Buffer.alloc(26 * 1024 * 1024, 1);
  await p.getByTestId("attachment-input").setInputFiles({ name: "grande.bin", mimeType: "application/octet-stream", buffer: big });
  const ms = await until(() => toastText(p).then((t) => t.includes("El archivo supera el tamaño máximo permitido.")));
  assert(ms >= 0, `toast: ${await toastText(p)}`);
  await p.screenshot({ path: `${SHOTS}/02-too-large.png` });
  await sleep(1500);
  const after = sql(`select count(*) from storage.objects where bucket_id='attachments'`);
  const rowsAfter = sql(`select count(*) from attachments`);
  assert(before === after && rowsBefore === rowsAfter, `objects ${before}->${after}, rows ${rowsBefore}->${rowsAfter}`);
  return `toast "${(await toastText(p)).slice(0, 120)}", objects ${before}->${after}, rows ${rowsBefore}->${rowsAfter}`;
});

await check("AC22 26 MB direct Storage upload (bypassing the UI) rejected by the bucket", async () => {
  const auth = await fetch(`${SUPA}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: ANON, "content-type": "application/json" },
    body: JSON.stringify({ email: "ana@demo.local", password: "Demo1234!" }),
  }).then((r) => r.json());
  const ticket = sql(`select id from tickets where key='OPS-5' and organization_id='10000000-0000-4000-8000-000000000001'`);
  const path = `10000000-0000-4000-8000-000000000001/${ticket}/${crypto.randomUUID()}-direct.bin`;
  const res = await fetch(`${SUPA}/storage/v1/object/attachments/${path}`, {
    method: "POST",
    headers: { apikey: ANON, authorization: `Bearer ${auth.access_token}`, "content-type": "application/octet-stream" },
    body: Buffer.alloc(26 * 1024 * 1024, 1),
  });
  const text = await res.text();
  const stored = sql(`select count(*) from storage.objects where name='${path}'`);
  assert(res.status >= 400 && stored === "0", `status ${res.status} stored ${stored} ${text.slice(0, 120)}`);
  return `HTTP ${res.status} ${text.slice(0, 100)}; object stored: ${stored}`;
});

console.log("console errors:", JSON.stringify(consoleErrors));
writeFileSync(`${SHOTS}/results.json`, JSON.stringify({ results, consoleErrors }, null, 2));
await browser.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);
