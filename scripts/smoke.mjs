// Öffnet die veröffentlichte App wie ein iPhone und protokolliert, was beim Start passiert.
//   node scripts/smoke.mjs https://derhuhn-05.github.io/schwimmbad/
import { chromium, devices } from 'playwright';

const url = process.argv[2];
const browser = await chromium.launch();
let failed = false;
for (const [name, opts] of [['iPhone', devices['iPhone 13']], ['Desktop', {}]]) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  const t0 = Date.now();
  const at = () => `${((Date.now() - t0) / 1000).toFixed(1)} s`;
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && console.log(`  [${at()}] console.${m.type()}: ${m.text().slice(0, 300)}`));
  page.on('pageerror', (e) => console.log(`  [${at()}] FEHLER: ${String(e.stack || e).slice(0, 600)}`));
  page.on('requestfailed', (r) => console.log(`  [${at()}] Anfrage gescheitert: ${r.url().slice(0, 160)} – ${r.failure()?.errorText}`));
  page.on('response', (r) => r.status() >= 400 && console.log(`  [${at()}] HTTP ${r.status()}: ${r.url().slice(0, 160)}`));
  console.log(`== ${name}`);
  await page.goto(url, { waitUntil: 'load', timeout: 30000 });
  let gone = false;
  for (let i = 0; i < 40 && !gone; i++) {
    gone = (await page.locator('.splash').count()) === 0;
    if (!gone) await page.waitForTimeout(500);
  }
  const text = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 160);
  console.log(`  Ladebildschirm ${gone ? 'weg' : 'HÄNGT'} nach ${at()} → ${text}`);
  await page.screenshot({ path: `smoke-${name}.png` });
  if (!gone) failed = true;
  await ctx.close();
}
await browser.close();
process.exit(failed ? 1 : 0);
