// Worker voor de weekplanning: controleert bij ELK verzoek wie er is ingelogd.
// - /auth/*  -> inloggen met Google (src/auth.js)
// - /api/*   -> de API (src/api.js)
// - /        -> de pagina, alleen voor ingelogde @just-lead.nl-adressen
// Zolang de Google-instellingen ontbreken, blijft alles dicht.
import { handle } from './api.js';
import { identify, domainOk, configured, login, callback, sessionCookie, clearCookies } from './auth.js';
import INDEX from '../public/index.html';

const SEC = { 'x-frame-options': 'DENY', 'referrer-policy': 'same-origin', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function page(status, title, text, button = '', headers = {}) {
  const html = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Weekplanning De Kapel</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#fff;color:#0a0a0b;padding:16px}main{max-width:420px;display:grid;gap:14px}h1{font-size:28px;margin:0;letter-spacing:-.02em}p{margin:0;color:#3a3a3a;line-height:1.5}a.b{justify-self:start;background:#0a0a0b;color:#fff;text-decoration:none;border-radius:999px;padding:10px 20px}</style></head>
<body><main><h1>${esc(title)}</h1><p>${esc(text)}</p>${button}</main></body></html>`;
  const h = new Headers({ 'content-type': 'text/html; charset=utf-8', ...SEC });
  for (const [k, v] of Object.entries(headers)) [].concat(v).forEach((x) => h.append(k, x));
  return new Response(html, { status, headers: h });
}
const loginButton = '<a class="b" href="/auth/login">Inloggen met Google</a>';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (url.pathname.startsWith('/api/')) return handle(request, env);
    if (!local && !configured(env)) {
      return page(503, 'Nog even geduld', 'De weekplanning staat klaar, maar het inloggen met je @just-lead.nl-account wordt nog ingesteld.');
    }
    if (url.pathname === '/auth/login') return login(request, env);
    if (url.pathname === '/auth/callback') {
      const r = await callback(request, env);
      if (!r.email) return page(r.status, 'Inloggen lukt niet', r.reden, loginButton, { 'set-cookie': clearCookies });
      return new Response(null, { status: 302, headers: { location: '/', 'cache-control': 'no-store', 'set-cookie': await sessionCookie(r.email, env) } });
    }
    if (url.pathname === '/auth/logout') return page(200, 'Uitgelogd', 'Je bent uitgelogd.', loginButton, { 'set-cookie': clearCookies });
    if (url.pathname !== '/' && url.pathname !== '/index.html') return page(404, 'Niet gevonden', 'Deze pagina bestaat niet.');
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Methode niet toegestaan', { status: 405 });
    const email = await identify(request, env);
    if (!email) return page(401, 'Weekplanning De Kapel', 'Log in met je @just-lead.nl Google-account.', loginButton);
    if (!domainOk(email, env.ALLOWED_DOMAIN || 'just-lead.nl')) return page(403, 'Geen toegang', 'Deze planning is alleen voor @just-lead.nl-adressen.', loginButton, { 'set-cookie': clearCookies });
    return new Response(INDEX, { headers: { 'content-type': 'text/html; charset=utf-8', ...SEC, 'cache-control': 'no-cache' } });
  },
};
