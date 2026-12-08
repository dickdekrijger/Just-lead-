// Inloggen met Google, rechtstreeks in de Worker (zonder Cloudflare Access).
// Alleen geverifieerde adressen op ALLOWED_DOMAIN (standaard just-lead.nl).
//
// /auth/login     -> door naar Google (met state + PKCE, hd=just-lead.nl)
// /auth/callback  -> code inwisselen bij Google, adres controleren, sessiecookie zetten
// /auth/logout    -> sessiecookie weghalen
//
// Sessie = cookie met e-mail + vervaldatum, ondertekend met HMAC (SESSION_SECRET).
// Instellingen: GOOGLE_CLIENT_ID (var), GOOGLE_CLIENT_SECRET en SESSION_SECRET (secrets).

export const SESSION_COOKIE = 'wp_sessie';
const STATE_COOKIE = 'wp_login';
const SESSION_DAYS = 30;
const enc = new TextEncoder();

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function fromB64url(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '=';
  const bin = atob(s); const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
const randomToken = (n = 32) => b64url(crypto.getRandomValues(new Uint8Array(n)));
const hmacKey = (secret) => crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);

export function domainOk(email, domain) {
  const d = String(domain || '').toLowerCase().replace(/^@/, '');
  return !!d && typeof email === 'string' && email.toLowerCase().endsWith('@' + d);
}
export const googleOn = (env) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
// Open zodra er een sessiegeheim is en minstens één manier van inloggen (teamcode of Google).
export const configured = (env) => !!(env.SESSION_SECRET && String(env.SESSION_SECRET).length >= 32 && (env.TEAM_CODE || googleOn(env)));
export const TEAM_EMAIL = 'team@just-lead.nl';

async function sameText(a, b) {
  const h = async (s) => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(String(s))));
  const [x, y] = await Promise.all([h(a), h(b)]);
  let r = 0; for (let i = 0; i < x.length; i++) r |= x[i] ^ y[i];
  return r === 0;
}
// Inloggen met de teamcode (TEAM_CODE). Geeft {email} of null.
export async function codeLogin(request, env) {
  if (!env.TEAM_CODE) return null;
  const f = await request.formData().catch(() => null);
  const code = String((f && f.get('code')) || '').trim();
  if (!code || !(await sameText(code, env.TEAM_CODE))) return null;
  return { email: TEAM_EMAIL };
}

export async function makeSession(email, secret, now = Date.now()) {
  const body = b64url(enc.encode(JSON.stringify({ e: email, x: now + SESSION_DAYS * 864e5 })));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body));
  return body + '.' + b64url(sig);
}
export async function readSession(value, secret, now = Date.now()) {
  if (!value || !secret) return null;
  const [body, sig] = String(value).split('.');
  if (!body || !sig) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), fromB64url(sig), enc.encode(body));
    if (!ok) return null;
    const { e, x } = JSON.parse(new TextDecoder().decode(fromB64url(body)));
    if (typeof e !== 'string' || typeof x !== 'number' || x < now) return null;
    return e.toLowerCase();
  } catch (err) { return null; }
}

export function readCookie(request, name) {
  for (const part of (request.headers.get('cookie') || '').split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return '';
}
const cookie = (name, value, maxAge, path = '/') => `${name}=${encodeURIComponent(value)}; Path=${path}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;

// Geeft het e-mailadres van de ingelogde gebruiker, of null.
// DEV_EMAIL werkt alleen op localhost (wrangler dev), nooit online.
export async function identify(request, env) {
  const host = new URL(request.url).hostname;
  if (env.DEV_EMAIL && (host === 'localhost' || host === '127.0.0.1')) return String(env.DEV_EMAIL).toLowerCase();
  if (!configured(env)) return null;
  return readSession(readCookie(request, SESSION_COOKIE), env.SESSION_SECRET);
}

const redirectUri = (url) => url.origin + '/auth/callback';

export async function login(request, env) {
  const url = new URL(request.url);
  const state = randomToken(), verifier = randomToken(48);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', enc.encode(verifier)));
  const g = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  g.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri(url), response_type: 'code',
    scope: 'openid email', state, code_challenge: challenge, code_challenge_method: 'S256',
    hd: String(env.ALLOWED_DOMAIN || 'just-lead.nl'), prompt: 'select_account',
  }).toString();
  return new Response(null, { status: 302, headers: { location: g.toString(), 'set-cookie': cookie(STATE_COOKIE, state + '.' + verifier, 600, '/auth'), 'cache-control': 'no-store' } });
}

// Resultaat: {email} bij succes, anders {status, reden}.
export async function callback(request, env, fetchFn = fetch) {
  const url = new URL(request.url);
  const [state, verifier] = readCookie(request, STATE_COOKIE).split('.');
  if (url.searchParams.get('error')) return { status: 401, reden: 'Inloggen is afgebroken.' };
  if (!state || !verifier || url.searchParams.get('state') !== state) return { status: 400, reden: 'De inlogpoging is verlopen. Probeer het opnieuw.' };
  const code = url.searchParams.get('code');
  if (!code) return { status: 400, reden: 'Geen inlogcode ontvangen.' };
  const r = await fetchFn('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: redirectUri(url), grant_type: 'authorization_code', code_verifier: verifier }),
  });
  if (!r.ok) return { status: 401, reden: 'Google heeft de inlog niet bevestigd.' };
  const { id_token: idToken } = await r.json();
  // Het token komt rechtstreeks van Google over HTTPS (OpenID Connect 3.1.3.7); we controleren de inhoud.
  let c;
  try { c = JSON.parse(new TextDecoder().decode(fromB64url(String(idToken).split('.')[1]))); } catch (e) { return { status: 401, reden: 'Ongeldig antwoord van Google.' }; }
  const domain = String(env.ALLOWED_DOMAIN || 'just-lead.nl').toLowerCase();
  if (c.aud !== env.GOOGLE_CLIENT_ID || !['https://accounts.google.com', 'accounts.google.com'].includes(c.iss)) return { status: 401, reden: 'Ongeldig antwoord van Google.' };
  if (typeof c.exp !== 'number' || c.exp * 1000 < Date.now()) return { status: 401, reden: 'Inlog verlopen, probeer het opnieuw.' };
  if (c.email_verified !== true || !domainOk(c.email, domain) || String(c.hd || '').toLowerCase() !== domain) {
    return { status: 403, reden: `Alleen @${domain}-accounts hebben toegang.` };
  }
  return { email: String(c.email).toLowerCase() };
}

export async function sessionCookie(email, env) { return cookie(SESSION_COOKIE, await makeSession(email, env.SESSION_SECRET), SESSION_DAYS * 86400); }
export const clearCookies = [cookie(SESSION_COOKIE, '', 0), cookie(STATE_COOKIE, '', 0, '/auth')];
