// Instellingen: uit de Worker-configuratie (vars/secrets) of, als die leeg zijn,
// uit de tabel config (ingevuld via /setup). Het Client secret staat versleuteld
// in de database (AES-GCM met een sleutel afgeleid van SESSION_SECRET).
const enc = new TextEncoder();
const b64 = (u8) => btoa(String.fromCharCode(...new Uint8Array(u8))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); };

async function aesKey(sessionSecret) {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode('weekplanning-config:' + sessionSecret));
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}
export async function seal(text, sessionSecret) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(sessionSecret), enc.encode(text));
  return b64(iv) + '.' + b64(ct);
}
export async function unseal(value, sessionSecret) {
  const [iv, ct] = String(value || '').split('.');
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(iv) }, await aesKey(sessionSecret), unb64(ct));
  return new TextDecoder().decode(pt);
}

let cache = null; // {at, vals}
export function clearSettingsCache() { cache = null; }

// Geeft env aangevuld met GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET uit de database.
export async function withSettings(env) {
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) return env;
  if (!env.DB || !env.SESSION_SECRET) return env;
  if (!cache || Date.now() - cache.at > 60_000) {
    const vals = {};
    try {
      const { results } = await env.DB.prepare('SELECT k, v FROM config').all();
      for (const r of results || []) vals[r.k] = r.v;
      if (vals.google_client_secret) vals.google_client_secret = await unseal(vals.google_client_secret, env.SESSION_SECRET);
    } catch (e) { /* tabel leeg of sleutel gewijzigd: niet ingesteld */ }
    cache = { at: Date.now(), vals };
  }
  return {
    ...env,
    GOOGLE_CLIENT_ID: env.GOOGLE_CLIENT_ID || cache.vals.google_client_id || '',
    GOOGLE_CLIENT_SECRET: env.GOOGLE_CLIENT_SECRET || cache.vals.google_client_secret || '',
  };
}

export async function saveSettings(env, { clientId, clientSecret }) {
  const at = new Date().toISOString();
  const sql = 'INSERT INTO config (k, v, updated_at) VALUES (?1, ?2, ?3) ON CONFLICT (k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at';
  await env.DB.batch([
    env.DB.prepare(sql).bind('google_client_id', clientId, at),
    env.DB.prepare(sql).bind('google_client_secret', await seal(clientSecret, env.SESSION_SECRET), at),
  ]);
  clearSettingsCache();
}
