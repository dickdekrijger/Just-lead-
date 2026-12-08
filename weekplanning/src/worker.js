// Worker voor de weekplanning: controleert bij ELK verzoek wie er is ingelogd.
// - /api/*  -> de API (src/api.js)
// - de rest -> de pagina, alleen voor ingelogde @just-lead.nl-adressen
// Zonder Access-instellingen (ACCESS_TEAM_DOMAIN/ACCESS_AUD) blijft alles dicht.
import { handle } from './api.js';
import { identify, domainOk } from './auth.js';
import INDEX from '../public/index.html';

function page(status, title, text) {
  const html = `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Weekplanning De Kapel</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;background:#fff;color:#0a0a0b;padding:16px}main{max-width:420px}h1{font-size:26px;margin:0 0 10px}p{color:#3a3a3a;line-height:1.5}</style></head>
<body><main><h1>${title}</h1><p>${text}</p></main></body></html>`;
  return new Response(html, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) return handle(request, env);
    const local = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    if (!local && (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD)) {
      return page(503, 'Nog even geduld', 'De weekplanning staat klaar, maar het inloggen met je @just-lead.nl-account wordt nog ingesteld.');
    }
    const email = await identify(request, env);
    if (!email) return page(401, 'Niet ingelogd', 'Log in met je @just-lead.nl Google-account. Herlaad de pagina om opnieuw in te loggen.');
    if (!domainOk(email, env.ALLOWED_DOMAIN || 'just-lead.nl')) {
      return page(403, 'Geen toegang', 'Deze planning is alleen voor @just-lead.nl-adressen.');
    }
    if (url.pathname !== '/' && url.pathname !== '/index.html') return page(404, 'Niet gevonden', 'Deze pagina bestaat niet.');
    if (request.method !== 'GET' && request.method !== 'HEAD') return new Response('Methode niet toegestaan', { status: 405 });
    return new Response(INDEX, { headers: {
      'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache',
      'x-frame-options': 'DENY', 'referrer-policy': 'same-origin', 'x-content-type-options': 'nosniff',
    } });
  },
};
