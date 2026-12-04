// Eind-tot-eindtest: start 'wrangler pages dev' met een lokale database en laat
// twee browsers (twee collega's) de planning gebruiken. Verzonnen gegevens.
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const PORT = 8799, BASE = `http://localhost:${PORT}`;
const state = mkdtempSync(join(tmpdir(), 'wp-e2e-'));
const run = (cmd) => execSync(cmd, { stdio: 'pipe' }).toString();
run(`npx wrangler d1 migrations apply jl-weekplanning --local --persist-to ${state}`);
const srv = spawn('npx', ['wrangler', 'pages', 'dev', '--port', String(PORT), '--persist-to', state, '--binding', 'DEV_EMAIL=test@just-lead.nl'], { stdio: 'pipe', detached: true });
const stop = () => { try { process.kill(-srv.pid, 'SIGTERM'); } catch (e) {} };
let log = ''; srv.stdout.on('data', (d) => (log += d)); srv.stderr.on('data', (d) => (log += d));
const fail = (m) => { console.error('MISLUKT:', m); console.error(log.slice(-3000)); stop(); process.exit(1); };
for (let i = 0; ; i++) {
  try { const r = await fetch(BASE + '/api/me'); if (r.ok) break; } catch (e) {}
  if (i > 120) fail('server start niet'); await new Promise((r) => setTimeout(r, 500));
}
const b = await chromium.launch();
try {
  const open = async () => { const p = await b.newPage(); p.on('pageerror', (e) => fail(e.message)); await p.route('**/fonts.g*/**', (r) => r.abort()); await p.goto(BASE); await p.waitForFunction(() => document.getElementById('sy').textContent.startsWith('Gedeeld')); return p; };
  const row = (p, n) => p.locator(`tr:has(td.who b:text-is("${n}"))`);
  const txt = async (p, n) => (await row(p, n).innerText()).replace(/\s+/g, ' ');
  const a = await open();
  console.log('status:', await a.locator('#sy').innerText());
  await row(a, 'Yannick').locator('select[data-fpart]').selectOption('o');
  await row(a, 'Yannick').locator('button[data-flex][data-day="ma"]').click();
  await row(a, 'Yannick').locator('button.pick[data-day="wo"]').click();
  await a.waitForTimeout(800);
  const st = await (await fetch(BASE + '/api/state')).json();
  console.log('server:', JSON.stringify(Object.values(st.state.flex)));
  if (!JSON.stringify(st.state.flex).includes('"day":"wo"')) fail('niet op server opgeslagen');
  const bpage = await open();
  const t = await txt(bpage, 'Yannick');
  console.log('andere browser ziet:', t);
  if (!t.includes('maandag ochtend + woensdag ochtend')) fail('andere browser ziet het niet');
  // collega B haalt woensdag weg; A ziet het na verversen (poll bij terugkeer)
  await row(bpage, 'Yannick').locator('button[data-unflex][data-day="wo"]').click();
  await bpage.waitForTimeout(800);
  await a.reload(); await a.waitForFunction(() => document.getElementById('sy').textContent.startsWith('Gedeeld'));
  const t2 = await txt(a, 'Yannick');
  console.log('na weghalen door ander:', t2);
  if (!t2.includes('nog een halve dag kiezen')) fail('weghalen niet zichtbaar');
  // vrije dag en teamlead-aanpassing
  await row(a, 'Bart').locator('button[data-off]').click();
  await a.locator('#mod button[data-sel="vr"]').click(); await a.locator('#mod button[data-a="send"]').click();
  await a.waitForTimeout(800);
  const st2 = await (await fetch(BASE + '/api/state')).json();
  if (!Object.keys(st2.state.off).some((k) => k.endsWith('_Bart_vr'))) fail('vrije dag niet opgeslagen');
  console.log('vrije dag opgeslagen: ok');
  await a.setViewportSize({ width: 1280, height: 900 });
  await a.screenshot({ path: process.env.SHOT || join(state, 'shot.png') });
  console.log('ALLES GOED');
} finally { await b.close(); stop(); rmSync(state, { recursive: true, force: true }); }
