// Unittests voor de inlogcontrole en de API, met een nep-database en een
// zelf gemaakte sleutel. Geen echte gegevens.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyAccessJwt, domainOk, identify } from '../src/auth.js';
import { handle } from '../src/api.js';

const TEAM = 'voorbeeld.cloudflareaccess.com';
const AUD = 'aud-voorbeeld-123';
const { publicKey, privateKey } = await crypto.subtle.generateKey(
  { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'k1' };
const certs = async (url) => {
  assert.equal(url, `https://${TEAM}/cdn-cgi/access/certs`);
  return new Response(JSON.stringify({ keys: [jwk] }));
};
const b64 = (o) => Buffer.from(typeof o === 'string' ? o : JSON.stringify(o)).toString('base64url');
async function token(claims = {}, header = {}) {
  const now = Math.floor(Date.now() / 1000);
  const h = b64({ alg: 'RS256', kid: 'k1', ...header });
  const p = b64({ aud: [AUD], iss: `https://${TEAM}`, exp: now + 600, iat: now, email: 'jan@just-lead.nl', ...claims });
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, new TextEncoder().encode(h + '.' + p));
  return h + '.' + p + '.' + Buffer.from(sig).toString('base64url');
}
const opts = { team: TEAM, aud: AUD, fetchFn: certs };

test('geldig token geeft het e-mailadres', async () => {
  assert.equal(await verifyAccessJwt(await token(), opts), 'jan@just-lead.nl');
});
test('verlopen, verkeerd publiek, verkeerde uitgever en vervalste tokens worden geweigerd', async () => {
  await assert.rejects(verifyAccessJwt(await token({ exp: 1 }), opts));
  await assert.rejects(verifyAccessJwt(await token({ aud: ['ander'] }), opts));
  await assert.rejects(verifyAccessJwt(await token({ iss: 'https://kwaad.example' }), opts));
  const t = await token();
  const [h, , sig] = t.split('.');
  await assert.rejects(verifyAccessJwt(h + '.' + b64({ aud: [AUD], iss: `https://${TEAM}`, exp: 9e9, email: 'baas@just-lead.nl' }) + '.' + sig, opts));
  await assert.rejects(verifyAccessJwt(await token({}, { alg: 'none' }), opts));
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
  assert.equal(await identify(new Request('http://localhost:8788/api/me'), env), 'test@just-lead.nl');
  assert.equal(await identify(new Request('https://planning.example.nl/api/me'), env), null);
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
const env = (db) => ({ DB: db, ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ALLOWED_DOMAIN: 'just-lead.nl' });
const req = async (method, path, { body, email, origin } = {}) => {
  const headers = { 'cf-access-jwt-assertion': await token(email ? { email } : {}) };
  if (origin) headers.origin = origin;
  return new Request('https://planning.example.nl' + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
};

test('API: opslaan, lezen, weghalen en logboek', async () => {
  const db = fakeDb();
  let r = await handle(await req('PUT', '/api/doc/flex/2026-W49_Voorbeeld', { body: { week: '2026-W49', pm: 'Voorbeeld', slots: [{ day: 'ma', part: 'o' }] } }), env(db), certs);
  assert.equal(r.status, 200);
  r = await handle(await req('GET', '/api/state'), env(db), certs);
  const d = await r.json();
  assert.equal(d.email, 'jan@just-lead.nl');
  assert.deepEqual(d.state.flex['2026-W49_Voorbeeld'].slots, [{ day: 'ma', part: 'o' }]);
  r = await handle(await req('DELETE', '/api/doc/flex/2026-W49_Voorbeeld'), env(db), certs);
  assert.equal(r.status, 200);
  assert.equal(db.docs.size, 0);
  assert.equal(db.log.length, 2);
  assert.equal(db.log[0][1], 'jan@just-lead.nl');
});
test('API: weigert zonder login, ander domein, onbekende collectie, andere herkomst en te groot', async () => {
  const db = fakeDb();
  assert.equal((await handle(new Request('https://planning.example.nl/api/state'), env(db), certs)).status, 401);
  assert.equal((await handle(await req('GET', '/api/state', { email: 'iemand@gmail.com' }), env(db), certs)).status, 403);
  assert.equal((await handle(await req('PUT', '/api/doc/geheim/x', { body: {} }), env(db), certs)).status, 400);
  assert.equal((await handle(await req('PUT', '/api/doc/flex/x', { body: {}, origin: 'https://kwaad.example' }), env(db), certs)).status, 403);
  assert.equal((await handle(await req('PUT', '/api/doc/flex/x', { body: { t: 'x'.repeat(9000) } }), env(db), certs)).status, 413);
  assert.equal((await handle(await req('PUT', '/api/doc/flex/x', { body: [1] }), env(db), certs)).status, 400);
  assert.equal((await handle(new Request('https://planning.example.nl/api/state', { headers: { 'cf-access-jwt-assertion': await token() } }), { DB: db }, certs)).status, 401, 'zonder Access-instellingen alles dicht');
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
test('worker: pagina dicht zonder Access-instellingen, zonder login of bij ander domein', async () => {
  const realFetch = globalThis.fetch;
  globalThis.fetch = certs;
  try {
    const go = async (env, headers = {}) => worker.fetch(new Request('https://planning.example.nl/', { headers }), env);
    assert.equal((await go({})).status, 503);
    const cfg = { ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: AUD, ALLOWED_DOMAIN: 'just-lead.nl' };
    assert.equal((await go(cfg)).status, 401);
    assert.equal((await go(cfg, { 'cf-access-jwt-assertion': await token({ email: 'x@gmail.com' }) })).status, 403);
    const ok = await go(cfg, { 'cf-access-jwt-assertion': await token() });
    assert.equal(ok.status, 200);
    assert.ok((await ok.text()).includes('De Kapel'));
    assert.equal((await worker.fetch(new Request('https://planning.example.nl/geheim', { headers: { 'cf-access-jwt-assertion': await token() } }), cfg)).status, 404);
  } finally { globalThis.fetch = realFetch; }
});
