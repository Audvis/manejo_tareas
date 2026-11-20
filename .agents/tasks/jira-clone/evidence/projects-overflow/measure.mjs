// Projects page overflow check (not part of the app). Drives Edge headless via
// playwright-core, screenshots /es/demo/projects at several widths and measures
// every project card against its descendants. Usage:
//   node measure.mjs <label> [theme]   (theme: light | dark, default light)
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const BASE = "http://localhost:3000";
const OUT = process.env.OUT_DIR ?? dirname(fileURLToPath(import.meta.url));
const label = process.argv[2] ?? "before";
const theme = process.argv[3] ?? "light";
const widths = (process.env.WIDTHS ?? "1440,1024,768,390").split(",").map(Number);
mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: "msedge", headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  colorScheme: theme,
});
await context.addInitScript((t) => {
  try {
    localStorage.setItem("theme", t);
  } catch {}
}, theme);
const p = await context.newPage();
p.setDefaultNavigationTimeout(120000);

await p.goto(`${BASE}/es/login?next=/es/demo/projects`);
await p.locator('input[name="email"]').first().fill("owner@demo.local");
await p.locator('input[name="password"]').fill("Demo1234!");
await p.getByTestId("login-submit").click();
await p.waitForURL((u) => u.pathname === "/es/demo/projects", { timeout: 60000 });

const report = {};
for (const w of widths) {
  await p.setViewportSize({ width: w, height: 900 });
  await p.goto(`${BASE}/es/demo/projects`);
  await p.getByTestId("project-list").waitFor({ timeout: 60000 });
  await p.waitForTimeout(500);
  const m = await p.evaluate(() => {
    const doc = document.documentElement;
    const cards = [...document.querySelectorAll('[data-testid^="project-"][data-slot="card"], [data-testid="project-list"] > *')];
    const seen = new Set();
    const out = [];
    for (const card of cards) {
      if (seen.has(card)) continue;
      seen.add(card);
      const cr = card.getBoundingClientRect();
      const offenders = [];
      for (const el of card.querySelectorAll("*")) {
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        const dx = Math.max(cr.left - r.left, r.right - cr.right);
        const dy = Math.max(cr.top - r.top, r.bottom - cr.bottom);
        if (dx > 0.5 || dy > 0.5) {
          offenders.push({
            tag: el.tagName.toLowerCase(),
            cls: (el.getAttribute("class") ?? "").slice(0, 60),
            text: (el.textContent ?? "").trim().slice(0, 40),
            overRight: Math.round(r.right - cr.right),
            overBottom: Math.round(r.bottom - cr.bottom),
          });
        }
      }
      // Keep only outermost offenders.
      out.push({
        card: card.getAttribute("data-testid"),
        width: Math.round(cr.width),
        height: Math.round(cr.height),
        scrollWidth: card.scrollWidth,
        clientWidth: card.clientWidth,
        scrollHeight: card.scrollHeight,
        clientHeight: card.clientHeight,
        offenderCount: offenders.length,
        offenders: offenders.slice(0, 6),
      });
    }
    return {
      dark: doc.classList.contains("dark"),
      docScrollWidth: doc.scrollWidth,
      viewport: window.innerWidth,
      cards: out,
    };
  });
  report[w] = m;
  await p.screenshot({ path: join(OUT, `${label}-${theme}-${w}.png`), fullPage: true });
  const bad = m.cards.filter((c) => c.offenderCount > 0 || c.scrollWidth > c.clientWidth);
  console.log(
    `${w}px dark=${m.dark} doc ${m.docScrollWidth}/${m.viewport} | ` +
      m.cards.map((c) => `${c.card}: ${c.width}x${c.height} sw=${c.scrollWidth}/${c.clientWidth} sh=${c.scrollHeight}/${c.clientHeight} off=${c.offenderCount}`).join(" | "),
  );
  for (const c of bad) for (const o of c.offenders) console.log(`   ${c.card} <${o.tag}> "${o.text}" right+${o.overRight} bottom+${o.overBottom} [${o.cls}]`);
}
writeFileSync(join(OUT, `${label}-${theme}.json`), JSON.stringify(report, null, 2));
await browser.close();
