// Weekplanning De Kapel: Cloudflare Worker + één Durable Object als centrale opslag.
//
// Waarom een Durable Object: alle wijzigingen van alle apparaten lopen door één
// plek, één voor één. Daardoor kan de server veilig controleren of een dag vol
// is voordat hij opslaat, en overschrijft niemand elkaars gegevens.

import { DurableObject } from 'cloudflare:workers';
import { COLLS, applyOp, emptyState, validateOp } from '../public/logic.js';
import ASSETS from './generated/assets.js';

const COOKIE = 'wp_toegang';
const MAX_BODY = 4000;

const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const tokenFor = (code) => sha256('weekplanning:' + code);

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function readCookie(req, name) {
  const h = req.headers.get('cookie') || '';
  for (const part of h.split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return '';
}

const cookieHeader = (token) =>
  `${COOKIE}=${token}; Path=/; Max-Age=${60 * 60 * 24 * 365}; HttpOnly; Secure; SameSite=Lax`;

function loginPage(error = '') {
  const html = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>JUST.LEAD Weekplanning</title><style>
:root{color-scheme:light}body{margin:0;min-height:100vh;display:grid;place-items:center;background:#fff;color:#0a0a0b;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;padding:16px}
form{display:grid;gap:14px;max-width:360px;width:100%}h1{margin:0;font-size:28px;letter-spacing:-.02em}
input{font:inherit;font-size:16px;border:0;border-bottom:1.5px solid #0a0a0b66;padding:8px 2px}
button{font:inherit;border:0;border-radius:999px;padding:10px 18px;background:#0a0a0b;color:#fff;cursor:pointer}
p{margin:0;color:#6b6b6b;font-size:14px}.err{color:#A3241B}</style></head><body>
<form method="post" action="/login"><h1>Weekplanning De Kapel</h1><p>Vul de teamcode in. Die krijg je van je teamlead.</p>
${error ? `<p class="err">${error}</p>` : ''}<input name="code" type="password" autocomplete="current-password" aria-label="Teamcode" required autofocus>
<button type="submit">Openen</button></form></body></html>`;
  return new Response(html, { status: error ? 401 : 200, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);

    if (url.pathname === '/api/health') return json({ ok: true });

    // Toegang: één gedeelde teamcode (secret TEAM_CODE). Zonder ingestelde code is de app dicht.
    if (!env.TEAM_CODE) return new Response('TEAM_CODE ontbreekt in de configuratie', { status: 503 });
    const expected = await tokenFor(env.TEAM_CODE);

    if (url.pathname === '/login' && req.method === 'POST') {
      const form = await req.formData().catch(() => null);
      const code = String(form?.get('code') || '');
      if (!timingSafeEqual(await tokenFor(code), expected)) return loginPage('Die code klopt niet.');
      return new Response(null, { status: 303, headers: { location: '/', 'set-cookie': cookieHeader(expected) } });
    }
    // Deelbare link: /?code=... zet de cookie en haalt de code uit de adresbalk.
    const qcode = url.searchParams.get('code');
    if (qcode !== null) {
      if (!timingSafeEqual(await tokenFor(qcode), expected)) return loginPage('Die code klopt niet.');
      url.searchParams.delete('code');
      return new Response(null, { status: 303, headers: { location: url.pathname + url.search + url.hash, 'set-cookie': cookieHeader(expected) } });
    }

    const authed = timingSafeEqual(readCookie(req, COOKIE), expected);
    if (!authed) {
      if (url.pathname.startsWith('/api/')) return json({ error: 'Niet ingelogd' }, 401);
      return loginPage();
    }

    if (url.pathname.startsWith('/api/')) {
      const stub = env.PLANNING.get(env.PLANNING.idFromName('de-kapel'));
      if (url.pathname === '/api/state' && req.method === 'GET') {
        const since = Number(url.searchParams.get('rev'));
        return json(await stub.getState(Number.isFinite(since) ? since : -1));
      }
      if (url.pathname === '/api/op' && req.method === 'POST') {
        // Alleen eigen origin (bescherming tegen formulieren van andere sites).
        const origin = req.headers.get('origin');
        if (origin && origin !== url.origin) return json({ error: 'Verkeerde herkomst' }, 403);
        const text = await req.text();
        if (text.length > MAX_BODY) return json({ error: 'Te veel gegevens' }, 413);
        let op;
        try { op = JSON.parse(text); } catch { return json({ error: 'Ongeldige JSON' }, 400); }
        const res = await stub.applyOp(op);
        return json(res, res.error ? 409 : 200);
      }
      return json({ error: 'Niet gevonden' }, 404);
    }

    const asset = req.method === 'GET' && ASSETS[url.pathname];
    if (!asset) return new Response('Niet gevonden', { status: 404 });
    return new Response(asset.body, { headers: { 'content-type': asset.type, 'cache-control': 'no-cache' } });
  },
};

export class Planning extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS docs (coll TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY (coll, id))`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v INTEGER NOT NULL)`);
    this.sql.exec(`INSERT OR IGNORE INTO meta (k, v) VALUES ('rev', 0)`);
  }

  rev() {
    return this.sql.exec(`SELECT v FROM meta WHERE k = 'rev'`).one().v;
  }

  load() {
    const state = emptyState();
    for (const row of this.sql.exec(`SELECT coll, id, data FROM docs`)) {
      if (COLLS.includes(row.coll)) state[row.coll][row.id] = JSON.parse(row.data);
    }
    return state;
  }

  /** Volledige staat, of alleen {rev} als er sinds `since` niets veranderd is. */
  async getState(since) {
    const rev = this.rev();
    if (since === rev) return { rev, unchanged: true };
    return { rev, state: this.load() };
  }

  /** Controleert en bewaart één wijziging. Alles synchroon: geen andere wijziging ertussen. */
  async applyOp(op) {
    const state = this.load();
    const error = validateOp(state, op);
    if (error) return { error, rev: this.rev(), state };
    const { coll, id, body } = op;
    if (body === null) {
      this.sql.exec(`DELETE FROM docs WHERE coll = ? AND id = ?`, coll, id);
    } else {
      this.sql.exec(
        `INSERT INTO docs (coll, id, data, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT (coll, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
        coll, id, JSON.stringify(body), new Date().toISOString(),
      );
    }
    this.sql.exec(`UPDATE meta SET v = v + 1 WHERE k = 'rev'`);
    return { rev: this.rev(), state: applyOp(state, op) };
  }
}
