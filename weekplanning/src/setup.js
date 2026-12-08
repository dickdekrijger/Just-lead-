// /setup: eenmalig de Google-login instellen (en eventueel de oude planning
// overzetten) vanuit de browser. Beveiligd met SETUP_CODE (Worker-geheim).
import { saveSettings } from './settings.js';
import { convert } from './importeer.js';

const CLIENT_ID = /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function sameText(a, b) {
  const h = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(s))));
  const [x, y] = await Promise.all([h(a), h(b)]);
  let r = 0; for (let i = 0; i < x.length; i++) r |= x[i] ^ y[i];
  return r === 0;
}

function form(url, msg = '', ok = false) {
  const cb = url.origin + '/auth/callback';
  return `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Weekplanning instellen</title>
<style>body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#fff;color:#0a0a0b;padding:24px 16px}main{max-width:520px;margin:0 auto;display:grid;gap:16px}h1{font-size:28px;margin:0;letter-spacing:-.02em}p{margin:0;color:#3a3a3a;line-height:1.5}
label{display:grid;gap:6px;font-size:14px;font-weight:600}small{font-weight:400;color:#6b6b6b}input{font:inherit;font-size:16px;border:1.5px solid #0a0a0b66;border-radius:10px;padding:10px 12px}
code{background:#f3f3f3;border-radius:6px;padding:2px 6px;word-break:break-all}button{font:inherit;border:0;border-radius:999px;padding:12px 22px;background:#0a0a0b;color:#fff;cursor:pointer;justify-self:start}
.msg{border-radius:12px;padding:12px 14px}.bad{background:#FAE3E1;color:#A3241B}.good{background:#E2F1E8;color:#1E6B45}a{color:inherit}</style></head><body><main>
<h1>Weekplanning instellen</h1>
<p>Redirect-URI voor de OAuth-client in Google Cloud: <code>${esc(cb)}</code></p>
${msg ? `<div class="msg ${ok ? 'good' : 'bad'}">${msg}</div>` : ''}
<form method="post" action="/setup" style="display:grid;gap:14px" autocomplete="off">
<label>Instelcode <small>Krijg je van Dick.</small><input name="setup" type="password" required></label>
<label>Client ID <small>Eindigt op .apps.googleusercontent.com</small><input name="client_id" required spellcheck="false"></label>
<label>Client secret<input name="client_secret" type="password" required spellcheck="false"></label>
<label>Teamcode van de oude weekplanning <small>Optioneel: zet de gegevens van de oude planning over. Bestaande nieuwe gegevens blijven staan.</small><input name="oud" type="password"></label>
<button type="submit">Opslaan en live zetten</button></form></main></body></html>`;
}
const html = (body, status = 200) => new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer' } });

// Oude planning ophalen via de service binding OUD en in D1 zetten (niets overschrijven).
export async function importOud(env, teamcode) {
  if (!env.OUD) return { fout: 'koppeling met de oude weekplanning ontbreekt' };
  const login = await env.OUD.fetch('https://oud/login', { method: 'POST', redirect: 'manual', body: new URLSearchParams({ code: teamcode }) });
  const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
  if (login.status !== 303 || !cookie) return { fout: 'de teamcode van de oude weekplanning klopt niet' };
  const r = await env.OUD.fetch('https://oud/api/state', { headers: { cookie } });
  if (!r.ok) return { fout: 'ophalen bij de oude weekplanning mislukt (' + r.status + ')' };
  const { rows } = convert(await r.json());
  if (!rows.length) return { aantal: 0 };
  const at = new Date().toISOString(), who = 'import-oude-weekplanning';
  const stmts = [];
  for (const x of rows) {
    const d = JSON.stringify(x.data);
    stmts.push(env.DB.prepare('INSERT INTO docs (coll, id, data, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, ?5) ON CONFLICT (coll, id) DO NOTHING').bind(x.coll, x.id, d, at, who));
    stmts.push(env.DB.prepare('INSERT INTO log (at, who, action, coll, id, data) VALUES (?1, ?2, ?3, ?4, ?5, ?6)').bind(at, who, 'import', x.coll, x.id, d));
  }
  for (let i = 0; i < stmts.length; i += 50) await env.DB.batch(stmts.slice(i, i + 50));
  return { aantal: rows.length };
}

export async function setup(request, env) {
  const url = new URL(request.url);
  if (!env.SETUP_CODE || !env.SESSION_SECRET || !env.DB) return html(form(url, 'Instellen staat uit.'), 404);
  if (request.method === 'GET') return html(form(url));
  if (request.method !== 'POST') return new Response('Methode niet toegestaan', { status: 405 });
  const origin = request.headers.get('origin');
  if (origin && origin !== url.origin) return html(form(url, 'Verkeerde herkomst.'), 403);
  const f = await request.formData();
  const get = (k) => String(f.get(k) || '').trim();
  if (!(await sameText(get('setup'), env.SETUP_CODE))) return html(form(url, 'De instelcode klopt niet.'), 403);
  const clientId = get('client_id'), clientSecret = get('client_secret'), oud = get('oud');
  if (!CLIENT_ID.test(clientId)) return html(form(url, 'Dit lijkt geen geldig Client ID. Het eindigt op .apps.googleusercontent.com.'), 400);
  if (clientSecret.length < 10 || clientSecret.length > 200) return html(form(url, 'Vul het Client secret in.'), 400);
  await saveSettings(env, { clientId, clientSecret });
  let extra = '';
  if (oud) {
    const r = await importOud(env, oud).catch((e) => ({ fout: 'overzetten mislukt' }));
    extra = r.fout ? ` Oude gegevens: niet overgezet, ${esc(r.fout)}. Je kunt het opnieuw proberen met dezelfde gegevens.` : ` Oude gegevens: ${r.aantal} overgezet.`;
  }
  return html(form(url, `Opgeslagen. De Google-login staat aan.${extra} <a href="/auth/login">Test nu: inloggen met Google</a>`, true));
}
