// Proef met twee "apparaten" tegelijk tegen een draaiende server.
// Gebruik: BASE=http://localhost:8787 CODE=testcode node test/twee-gebruikers.e2e.mjs
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // vooraf geïnstalleerd, of npm i -D playwright
import assert from 'node:assert/strict';

const BASE = process.env.BASE || 'http://localhost:8787';
const CODE = process.env.CODE || 'testcode';
const WEEKS_AHEAD = Number(process.env.WEEKS_AHEAD || 30); // ver weg, zodat echte weken onaangeroerd blijven

const browser = await chromium.launch();
async function device() {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  page.on('pageerror', (e) => { throw e; });
  await page.goto(`${BASE}/?code=${encodeURIComponent(CODE)}`);
  await page.waitForSelector('#sy:has-text("Live gedeeld")');
  for (let i = 0; i < WEEKS_AHEAD; i++) await page.click('[data-a="next"]');
  return page;
}
const flexBtn = (page, pm, day) => page.locator(`button[data-flex="${pm}"][data-day="${day}"]`);
const hasFlex = (page, pm) => page.locator(`button.c.fx[data-flex="${pm}"]`).count();

const a = await device();
const b = await device();

const live = (p) => p.waitForSelector('#sy:has-text("Live gedeeld")');
const refresh = (p) => p.evaluate(() => window.dispatchEvent(new Event('focus')));
const flexCount = (p, n) => p.waitForFunction((n) => document.querySelectorAll('button.c.fx').length === n, n, { timeout: 15000 });

// 1. Twee mensen kiezen tegelijk een flexdag (donderdag): beide blijven staan, op beide apparaten.
await Promise.all([flexBtn(a, 'Yannick', 'do').click(), flexBtn(b, 'Bart', 'do').click()]);
for (const p of [a, b]) { await live(p); await refresh(p); await flexCount(p, 2); }
console.log('ok: gelijktijdige flexdagen staan op beide apparaten');

// 2. Laatste plek. Maandag zitten er vast 5. Steven en Bart erbij = 7, dan willen Stijn (a) en Yannick (b) tegelijk de 8e plek.
await a.click('button.c.fx[data-flex="Yannick"]'); await live(a);
await a.click('button.c.fx[data-flex="Bart"]'); await live(a);
await flexBtn(a, 'Steven', 'ma').click(); await live(a);
await flexBtn(a, 'Bart', 'ma').click(); await live(a);
await refresh(b); await flexCount(b, 2);
await b.waitForSelector('button.c.pick[data-flex="Yannick"][data-day="ma"]:not([disabled])');
await Promise.all([flexBtn(a, 'Stijn', 'ma').click(), flexBtn(b, 'Yannick', 'ma').click()]);
for (const p of [a, b]) await live(p);
const cookie = (await a.context().cookies()).map((c) => `${c.name}=${c.value}`).join('; ');
const res = await (await fetch(`${BASE}/api/state`, { headers: { cookie } })).json();
const monFlex = Object.values(res.state.flex).filter((r) => r.day === 'ma').map((r) => r.pm).sort();
console.log('maandag flex op server:', monFlex);
assert.equal(monFlex.length, 3, 'precies één van de twee mag de laatste plek krijgen');
for (const p of [a, b]) { await refresh(p); await flexCount(p, 3); }
assert.equal(await a.locator('button.c.pick[data-day="ma"]:not([disabled])').count(), 0, 'maandag is vol');
console.log('ok: laatste plek gaat naar één persoon, beide apparaten tonen hetzelfde');

// 3. Opruimen
for (const pm of ['Steven', 'Bart', 'Stijn', 'Yannick']) {
  if (await hasFlex(a, pm)) { await a.click(`button.c.fx[data-flex="${pm}"]`); await a.waitForSelector('#sy:has-text("Live gedeeld")'); }
}
await a.screenshot({ path: process.env.SHOT || '/dev/null', fullPage: true }).catch(() => {});
await browser.close();
console.log('alles ok');
