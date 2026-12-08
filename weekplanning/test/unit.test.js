// Unittests voor de inlogcontrole en de API, met een nep-database en een
// zelf gemaakte sleutel. Geen echte gegevens.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { domainOk, identify, makeSession, readSession, login, callback, SESSION_COOKIE } from '../src/auth.js';
import { handle } from '../src/api.js';

const SECRET = 'voorbeeld-geheim-voor-tests-0123456789abcdef';
const CFG = { GOOGLE_CLIENT_ID: 'client-voorbeeld.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'x', SESSION_SECRET: SECRET, ALLOWED_DOMAIN: 'just-lead.nl' };
const sess = async (email = 'jan@just-lead.nl') => SESSION_COOKIE + '=' + encodeURIComponent(await makeSession(email, SECRET));

test('sessie: geldig, vervalst, verlopen, ander geheim', async () => {
  const v = await makeSession('Jan@just-lead.nl', SECRET);
  assert.equal(await readSession(v, SECRET), 'jan@just-lead.nl');
  const [body, sig] = v.split('.');
  const nep = Buffer.from(JSON.stringify({ e: 'baas@just-lead.nl', x: 9e15 })).toString('base64url');
  assert.equal(await readSession(nep + '.' + sig, SECRET), null);
  assert.equal(await readSession(v, SECRET, Date.now() + 31 * 864e5), null);
  assert.equal(await readSession(v, 'ander-geheim-ander-geheim-ander-geheim'), null);
  assert.equal(await readSession('rommel', SECRET), null);
});
test('domeincheck', () => {
  assert.ok(domainOk('Jan@Just-Lead.nl', 'just-lead.nl'));
  assert.ok(!domainOk('jan@just-lead.nl.example.com', 'just-lead.nl'));
  assert.ok(!domainOk('jan@notjust-lead.nl', 'just-lead.nl'));
  assert.ok(!domainOk('jan@gmail.com', 'just-lead.nl'));
  assert.ok(!domainOk('jan@just-lead.nl', ''));
});
test('DEV_EMAIL werkt alleen op localhost', async () => {
  const env = { DEV_EMAIL: 'test@just-lead.nl' };
  assert.equal(await identify(new Request('http://localhost:8787/api/me'), env), 'test@just-lead.nl');
  assert.equal(await identify(new Request('https://planning.example.nl/api/me'), env), null);
});

// Google-login met een nagebootste Google
const idt = (c) => 'h.' + Buffer.from(JSON.stringify({ aud: CFG.GOOGLE_CLIENT_ID, iss: 'https://accounts.google.com', exp: Math.floor(Date.now() / 1000) + 600, email: 'jan@just-lead.nl', email_verified: true, hd: 'just-lead.nl', ...c })).toString('base64url') + '.s';
const fakeGoogle = (claims, seen = {}) => async (url, init) => { seen.url = url; seen.body = String(init.body); return new Response(JSON.stringify({ id_token: idt(claims) })); };
async function startLogin() {
  const r = await login(new Request('https://planning.example.nl/auth/login'), CFG);
  const loc = new URL(r.headers.get('location'));
  const c = r.headers.get('set-cookie').split(';')[0];
  return { r, loc, cookie: c, state: loc.searchParams.get('state') };
}
const cb = async (state, cookieHdr, claims, seen) => callback(new Request(`https://planning.example.nl/auth/callback?code=abc&state=${state}`, { headers: { cookie: cookieHdr } }), CFG, fakeGoogle(claims, seen));

test('login: stuurt naar Google met hd, state en PKCE', async () => {
  const { r, loc, cookie } = await startLogin();
  assert.equal(r.status, 302);
  assert.equal(loc.origin + loc.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(loc.searchParams.get('hd'), 'just-lead.nl');
  assert.equal(loc.searchParams.get('redirect_uri'), 'https://planning.example.nl/auth/callback');
  assert.equal(loc.searchParams.get('code_challenge_method'), 'S256');
  assert.match(cookie, /^wp_login=/);
});
test('callback: goed adres wordt ingelogd, code wordt met verifier ingewisseld', async () => {
  const { state, cookie } = await startLogin();
  const seen = {};
  assert.deepEqual(await cb(state, cookie, {}, seen), { email: 'jan@just-lead.nl' });
  assert.equal(seen.url, 'https://oauth2.googleapis.com/token');
  assert.match(seen.body, /code_verifier=/);
});
test('callback: weigert gmail, ander Workspace-domein, niet-geverifieerd, verkeerde client en foute state', async () => {
  const { state, cookie } = await startLogin();
  assert.equal((await cb(state, cookie, { email: 'jan@gmail.com', hd: undefined })).status, 403);
  assert.equal((await cb(state, cookie, { email: 'jan@just-lead.nl', hd: 'ander.nl' })).status, 403);
  assert.equal((await cb(state, cookie, { email_verified: false })).status, 403);
  assert.equal((await cb(state, cookie, { aud: 'iemand-anders' })).status, 401);
  assert.equal((await cb(state, cookie, { exp: 1 })).status, 401);
  assert.equal((await cb('andere-state', cookie, {})).status, 400);
  assert.equal((await cb(state, '', {})).status, 400);
});

// eenvoudige nep-D1
function fakeDb() {
  const docs = new Map(); const log = [];
  const stmt = (sql) => ({ sql, args: [], bind(...a) { this.args = a; return this; },
    async all() { return { results: [...docs.values()] }; } });
  return { docs, log, prepare: stmt, async batch(list) {
    for (const s of list) {
      if (s.sql.includes('INSERT INTO docs')) { const [coll, id, data] = s.args; docs.set(coll + '/' + id, { coll, id, data }); }
      else if (s.sql.startsWith('DELETE')) docs.delete(s.args[0] + '/' + s.args[1]);
      else if (s.sql.includes('INSERT INTO log')) log.push(s.args);
    }
  } };
}
const env = (db) => ({ DB: db, ...CFG });
const req = async (method, path, { body, email, origin } = {}) => {
  const headers = { cookie: await sess(email) };
  if (origin) headers.origin = origin;
  return new Request('https://planning.example.nl' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
};

test('API: opslaan, lezen, weghalen en logboek', async () => {
  const db = fakeDb();
  let r = await handle(await req('PUT', '/api/doc/flex/2026-W49_Voorbeeld', { body: { week: '2026-W49', pm: 'Voorbeeld', slots: [{ day: 'ma', part: 'o' }] } }), env(db));
  assert.equal(r.status, 200);
  r = await handle(await req('GET', '/api/state'), env(db));
  const d = await r.json();
  assert.equal(d.email, 'jan@just-lead.nl');
  assert.deepEqual(d.state.flex['2026-W49_Voorbeeld'].slots, [{ day: 'ma', part: 'o' }]);
  r = await handle(await req('DELETE', '/api/doc/flex/2026-W49_Voorbeeld'), env(db));
  assert.equal(r.status, 200);
  assert.equal(db.docs.size, 0);
  assert.equal(db.log.length, 2);
  assert.equal(db.log[0][1], 'jan@just-lead.nl');
});
test('API: weigert zonder login, ander domein, onbekende collectie, andere herkomst en te groot', async () => {
  const db = fakeDb();
  assert.equal((await handle(new Request('https://planning.example.nl/api/state'), env(db))).status, 401);
  assert.equal((await handle(await req('GET', '/api/state', { email: 'iemand@gmail.com' }), env(db))).status, 403);
  assert.equal((await handle(await req('PUT', '/api/doc/geheim/x', { body: {} }), env(db))).status, 400);
  assert.equal((await handle(await req('PUT', '/api/doc/flex/x', { body: {}, origin: 'https://kwaad.example' }), env(db))).status, 403);
  assert.equal((await handle(await req('PUT', '/api/doc/flex/x', { body: { t: 'x'.repeat(9000) } }), env(db))).status, 413);
  assert.equal((await handle(await req('PUT', '/api/doc/flex/x', { body: [1] }), env(db))).status, 400);
  assert.equal((await handle(new Request('https://planning.example.nl/api/state', { headers: { cookie: await sess() } }), { DB: db })).status, 401, 'zonder instellingen alles dicht');
  assert.equal(db.docs.size, 0);
});

// Overzetten van de oude weekplanning (verzonnen gegevens)
import { convert, toSql, normFlex } from '../src/importeer.js';
test('import: oude flexdag wordt slots, rest blijft gelijk, ongeldig wordt overgeslagen', () => {
  const oud = { rev: 7, state: {
    flex: { '2026-W50_Voorbeeld': { week: '2026-W50', pm: 'Voorbeeld', day: 'di', part: 'o' }, 'kapot id!': { day: 'ma' } },
    extra: { r1: { pm: 'Voorbeeld', week: '2026-W50', day: 'do', part: '', status: 'aangevraagd' } },
    off: { '2026-W50_Voorbeeld_vr': { week: '2026-W50', pm: 'Voorbeeld', day: 'vr', part: 'm' } },
    lead: {}, onbekend: { x: {} } } };
  const { rows, skipped } = convert(oud);
  assert.equal(rows.length, 3);
  assert.deepEqual(skipped, ['flex/kapot id!']);
  assert.deepEqual(rows.find((r) => r.coll === 'flex').data, { week: '2026-W50', pm: 'Voorbeeld', slots: [{ day: 'di', part: 'o' }] });
  assert.deepEqual(normFlex({ slots: [{ day: 'ma', part: 'o' }, { day: 'ma', part: 'm' }] }).slots, [{ day: 'ma', part: '' }]);
  const sql = toSql([{ coll: 'extra', id: "a'b", data: { t: "it's" } }], '2026-12-07T00:00:00Z');
  assert.ok(sql.includes("'a''b'") && sql.includes("it''s") && sql.includes('DO NOTHING'));
});

// De Worker laat de pagina alleen zien aan ingelogde @just-lead.nl-adressen
import worker from '../src/worker.js';
test('worker: dicht zonder instellingen, inlogscherm zonder sessie, pagina met sessie', async () => {
  const go = (env, cookieHdr = '', path = '/') => worker.fetch(new Request('https://planning.example.nl' + path, { headers: { cookie: cookieHdr } }), env);
  assert.equal((await go({})).status, 503);
  assert.equal((await go({}, '', '/auth/login')).status, 503);
  const zonder = await go(CFG);
  assert.equal(zonder.status, 401);
  assert.ok((await zonder.text()).includes('/auth/login'));
  assert.equal((await go(CFG, await sess('x@gmail.com'))).status, 403);
  const ok = await go(CFG, await sess());
  assert.equal(ok.status, 200);
  assert.ok((await ok.text()).includes('De Kapel'));
  assert.equal((await go(CFG, await sess(), '/geheim')).status, 404);
  const uit = await go(CFG, '', '/auth/logout');
  assert.match(uit.headers.get('set-cookie'), /wp_sessie=; Path=\/; Max-Age=0/);
});

test('teamcode: goede code geeft sessie, foute code niet, zonder TEAM_CODE dicht', async () => {
  const env = { SESSION_SECRET: SECRET, TEAM_CODE: 'voorbeeld-teamcode-123', ALLOWED_DOMAIN: 'just-lead.nl' };
  const post = (code, e = env, origin) => worker.fetch(new Request('https://planning.example.nl/auth/code', { method: 'POST', headers: origin ? { origin } : {}, body: new URLSearchParams({ code }) }), e);
  const goed = await post('voorbeeld-teamcode-123');
  assert.equal(goed.status, 303);
  const c = goed.headers.get('set-cookie').split(';')[0];
  assert.equal((await worker.fetch(new Request('https://planning.example.nl/', { headers: { cookie: c } }), env)).status, 200);
  assert.equal((await post('fout')).status, 401);
  assert.equal((await post('voorbeeld-teamcode-123', env, 'https://kwaad.example')).status, 401);
  assert.equal((await post('x', { SESSION_SECRET: SECRET })).status, 503);
  assert.equal((await worker.fetch(new Request('https://planning.example.nl/'), env)).status, 401);
});
