// Gegevens uit de oude weekplanning overzetten naar de nieuwe D1-database.
//
// Ophalen bij de oude site (teamcode nodig, staat nooit in de code):
//   OUD_URL=https://weekplanning.<subdomein>.workers.dev OUD_TEAMCODE=... node scripts/importeer-oud.mjs --remote
// Of vanuit een opgeslagen export (JSON van /api/state van de oude site):
//   node scripts/importeer-oud.mjs --file oud.json --remote
// --local schrijft naar de lokale testdatabase, zonder --remote/--local alleen een proefrun.
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { convert, toSql } from '../src/importeer.js';

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const val = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };

async function fetchOud() {
  const base = (process.env.OUD_URL || '').replace(/\/$/, '');
  const code = process.env.OUD_TEAMCODE || '';
  if (!base || !code) throw new Error('Zet OUD_URL en OUD_TEAMCODE, of gebruik --file.');
  // Inloggen zoals de browser: POST /login met de teamcode, cookie bewaren.
  const login = await fetch(base + '/login', { method: 'POST', redirect: 'manual', body: new URLSearchParams({ code }) });
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  if (login.status !== 303 || !cookie) throw new Error('Inloggen bij de oude weekplanning mislukt (status ' + login.status + ').');
  const r = await fetch(base + '/api/state', { headers: { cookie } });
  if (!r.ok) throw new Error('Ophalen mislukt (status ' + r.status + ').');
  return r.json();
}

let oud;
try { oud = val('--file') ? JSON.parse(readFileSync(val('--file'), 'utf8')) : await fetchOud(); }
catch (e) { console.error('Fout: ' + e.message); process.exit(1); }
const { rows, skipped } = convert(oud);
const per = rows.reduce((a, r) => ((a[r.coll] = (a[r.coll] || 0) + 1), a), {});
console.log('Gevonden:', JSON.stringify(per), skipped.length ? `overgeslagen (ongeldig): ${skipped.join(', ')}` : '');
if (!rows.length) { console.log('Niets over te zetten.'); process.exit(0); }
const target = flag('--remote') ? '--remote' : flag('--local') ? '--local' : null;
if (!target) { console.log('Proefrun: niets geschreven. Gebruik --remote (of --local) om echt te importeren.'); process.exit(0); }
const file = join(mkdtempSync(join(tmpdir(), 'wp-import-')), 'import.sql');
writeFileSync(file, toSql(rows));
const extra = val('--persist-to') ? ['--persist-to', val('--persist-to')] : [];
execFileSync('npx', ['wrangler', 'd1', 'execute', 'jl-weekplanning', target, '--file', file, '--yes', ...extra], { stdio: 'inherit' });
console.log('Klaar: ' + rows.length + ' documenten aangeboden; documenten die al in de nieuwe database stonden zijn niet overschreven.');
