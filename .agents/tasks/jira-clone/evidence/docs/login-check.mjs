// Docs verification (not part of the app): signs in as each seeded user with
// installed Edge via playwright-core and records landing URL, UI language and
// the organizations + roles shown in the org switcher.
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";

const BASE = "http://localhost:3000";
// Run from a folder with playwright-core installed; OUT_DIR = this folder.
const OUT = process.env.OUT_DIR;
mkdirSync(OUT, { recursive: true });
const USERS = [
  "owner@demo.local",
  "admin@demo.local",
  "ana@demo.local",
  "viewer@demo.local",
  "owner@acme.local",
];

const browser = await chromium.launch({ channel: "msedge", headless: true });
const results = [];
for (const email of USERS) {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  const p = await context.newPage();
  p.setDefaultNavigationTimeout(120000);
  const r = { email, ok: false };
  try {
    await p.goto(`${BASE}/es/login`);
    // Wait for hydration so the click runs the client submit handler.
    await p.waitForLoadState("networkidle");
    await p.locator('input[name="email"]').first().fill(email);
    await p.locator('input[name="password"]').fill("Demo1234!");
    await p.getByTestId("login-submit").click();
    await p.waitForURL((u) => !u.pathname.includes("/login"), {
      timeout: 60000,
    });
    await p.waitForLoadState("networkidle");
    r.url = p.url();
    r.lang = await p.locator("html").getAttribute("lang");
    await p.getByTestId("org-switcher").click();
    const opts = p.locator('[data-testid^="org-option-"]');
    await opts.first().waitFor();
    r.orgs = (await opts.allInnerTexts()).map((t) => t.replace(/\s+/g, " "));
    if (email === "owner@demo.local") {
      await p.screenshot({ path: `${OUT}/org-switcher.png` });
    }
    await p.keyboard.press("Escape");
    r.ok = true;
  } catch (err) {
    r.error = err instanceof Error ? err.message.split("\n")[0] : String(err);
    r.at = p.url();
    r.alert = (await p.locator('[role="alert"]').allInnerTexts()).join(" | ");
  }
  console.log(JSON.stringify(r));
  results.push(r);
  await context.close();
}
await browser.close();
writeFileSync(`${OUT}/login-results.json`, JSON.stringify(results, null, 2));
process.exit(results.every((r) => r.ok) ? 0 : 1);
