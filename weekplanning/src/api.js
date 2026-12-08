// API voor de weekplanning. Alle gegevens staan in D1 (tabel docs).
// GET    /api/state              alles in één keer (de dataset is klein)
// PUT    /api/doc/<coll>/<id>     document opslaan (JSON-object)
// DELETE /api/doc/<coll>/<id>     document weghalen
// GET    /api/me                 wie ben ik
import { identify, domainOk } from './auth.js';

export const COLLS = ['flex', 'extra', 'lead', 'off'];
const ID = /^[A-Za-z0-9_\-.:@+]{1,120}$/;
const MAX_BYTES = 8 * 1024;

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
});

export async function handle(request, env, fetchFn = fetch) {
  const email = await identify(request, env, fetchFn);
  if (!email) return json({ error: 'niet_ingelogd' }, 401);
  if (!domainOk(email, env.ALLOWED_DOMAIN || 'just-lead.nl')) return json({ error: 'geen_toegang' }, 403);

  const url = new URL(request.url);
  const method = request.method.toUpperCase();
  // Schrijven mag alleen vanaf de eigen pagina.
  if (method !== 'GET' && method !== 'HEAD') {
    const origin = request.headers.get('origin');
    if (origin && origin !== url.origin) return json({ error: 'verkeerde_herkomst' }, 403);
  }
  const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);

  if (parts.length === 1 && parts[0] === 'me' && method === 'GET') return json({ email });

  if (parts.length === 1 && parts[0] === 'state' && method === 'GET') {
    const { results } = await env.DB.prepare('SELECT coll, id, data FROM docs').all();
    const state = Object.fromEntries(COLLS.map((c) => [c, {}]));
    for (const r of results || []) {
      if (!state[r.coll]) continue;
      try { state[r.coll][r.id] = JSON.parse(r.data); } catch (e) { /* kapotte regel overslaan */ }
    }
    return json({ email, state });
  }

  if (parts.length === 3 && parts[0] === 'doc') {
    const [, coll, id] = parts;
    if (!COLLS.includes(coll) || !ID.test(id)) return json({ error: 'ongeldig_pad' }, 400);
    const at = new Date().toISOString();
    if (method === 'PUT') {
      const text = await request.text();
      if (new TextEncoder().encode(text).length > MAX_BYTES) return json({ error: 'te_groot' }, 413);
      let body;
      try { body = JSON.parse(text); } catch (e) { return json({ error: 'geen_json' }, 400); }
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'geen_object' }, 400);
      const data = JSON.stringify(body);
      await env.DB.batch([
        env.DB.prepare(`INSERT INTO docs (coll, id, data, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4, ?5)
          ON CONFLICT (coll, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, updated_by = excluded.updated_by`)
          .bind(coll, id, data, at, email),
        env.DB.prepare('INSERT INTO log (at, who, action, coll, id, data) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
          .bind(at, email, 'opslaan', coll, id, data),
      ]);
      return json({ ok: true });
    }
    if (method === 'DELETE') {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM docs WHERE coll = ?1 AND id = ?2').bind(coll, id),
        env.DB.prepare('INSERT INTO log (at, who, action, coll, id, data) VALUES (?1, ?2, ?3, ?4, ?5, NULL)')
          .bind(at, email, 'weghalen', coll, id),
      ]);
      return json({ ok: true });
    }
    return json({ error: 'methode_niet_toegestaan' }, 405);
  }
  return json({ error: 'niet_gevonden' }, 404);
}
