// Controle wie er is ingelogd. Cloudflare Access zet na de Google-login een
// ondertekend token (JWT) in de header Cf-Access-Jwt-Assertion. We controleren
// de handtekening, het publiek (AUD), de uitgever en de vervaldatum, en daarna
// of het e-mailadres op het toegestane domein eindigt.

const certCache = new Map(); // team-domein -> {keys, until}

function b64urlToBytes(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const b64urlJson = (s) => JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));

async function getKeys(team, fetchFn, force) {
  const hit = certCache.get(team);
  if (hit && !force && hit.until > Date.now()) return hit.keys;
  const r = await fetchFn(`https://${team}/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error('certs ' + r.status);
  const { keys } = await r.json();
  certCache.set(team, { keys, until: Date.now() + 3600_000 });
  return keys;
}

export async function verifyAccessJwt(token, { team, aud, fetchFn = fetch, now = Date.now() }) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('token ongeldig');
  const header = b64urlJson(parts[0]);
  const payload = b64urlJson(parts[1]);
  if (header.alg !== 'RS256') throw new Error('algoritme niet toegestaan');
  let keys = await getKeys(team, fetchFn, false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk) { keys = await getKeys(team, fetchFn, true); jwk = keys.find((k) => k.kid === header.kid); }
  if (!jwk) throw new Error('sleutel onbekend');
  const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256' },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(parts[2]),
    new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) throw new Error('handtekening klopt niet');
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!auds.includes(aud)) throw new Error('verkeerd publiek');
  if (payload.iss !== `https://${team}`) throw new Error('verkeerde uitgever');
  const t = Math.floor(now / 1000);
  if (typeof payload.exp !== 'number' || payload.exp < t) throw new Error('verlopen');
  if (typeof payload.nbf === 'number' && payload.nbf > t + 60) throw new Error('nog niet geldig');
  if (!payload.email) throw new Error('geen e-mail');
  return String(payload.email).toLowerCase();
}

export function domainOk(email, domain) {
  const d = String(domain || '').toLowerCase().replace(/^@/, '');
  return !!d && typeof email === 'string' && email.toLowerCase().endsWith('@' + d);
}

// Geeft het e-mailadres van de ingelogde gebruiker, of null.
// DEV_EMAIL werkt alleen op localhost (wrangler pages dev), nooit online.
export async function identify(request, env, fetchFn = fetch) {
  const host = new URL(request.url).hostname;
  if (env.DEV_EMAIL && (host === 'localhost' || host === '127.0.0.1')) return String(env.DEV_EMAIL).toLowerCase();
  const token = request.headers.get('cf-access-jwt-assertion');
  if (!token || !env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) return null;
  try {
    return await verifyAccessJwt(token, { team: env.ACCESS_TEAM_DOMAIN, aud: env.ACCESS_AUD, fetchFn });
  } catch (e) {
    return null;
  }
}
