// Session en cookie signé, pour les comptes identifiant + mot de passe (cf. api/account.js).
// Pas de table de sessions : le cookie porte { sub, name, exp }, signé HMAC-SHA256 avec AUTH_SECRET.
// Le profil (déjà vus, plateformes…) est rangé sous `sub` = `user:<identifiant>`.
import { HttpError } from './tmdb.js';

const SESSION = 'emp_session';
const SESSION_DAYS = 180;

export const authEnabled = () => !!(process.env.AUTH_SECRET && process.env.DATABASE_URL);

const enc = new TextEncoder();
const b64url = (buf) => Buffer.from(buf).toString('base64url');
const now = () => Math.floor(Date.now() / 1000);

const hmacKey = () =>
  crypto.subtle.importKey('raw', enc.encode(process.env.AUTH_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
    'verify',
  ]);

async function sign(payload) {
  const body = b64url(JSON.stringify(payload));
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(), enc.encode(body));
  return `${body}.${b64url(sig)}`;
}

/** Contenu d'un jeton signé et non expiré, sinon null. */
async function verify(token) {
  const [body, sig] = (token ?? '').split('.');
  if (!body || !sig) return null;
  const ok = await crypto.subtle.verify('HMAC', await hmacKey(), Buffer.from(sig, 'base64url'), enc.encode(body));
  if (!ok) return null;
  const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
  return payload.exp > now() ? payload : null;
}

function readCookie(request, name) {
  for (const part of (request.headers.get('cookie') ?? '').split(/;\s*/)) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i) === name) return decodeURIComponent(part.slice(i + 1));
  }
  return null;
}

function cookie(request, name, value, maxAge) {
  // Secure seulement en https : en dev, http://localhost.
  const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : '';
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

/** Cookie de session pour un compte ({ sub, name }). */
export async function sessionCookie(request, { sub, name }) {
  return cookie(request, SESSION, await sign({ sub, name, exp: now() + SESSION_DAYS * 86400 }), SESSION_DAYS * 86400);
}

export const logoutCookie = (request) => cookie(request, SESSION, '', 0);

/** Utilisateur connecté ({ sub, name }) ou null. 503 si les comptes ne sont pas configurés. */
export async function sessionUser(request) {
  if (!authEnabled()) throw new HttpError(503, 'Les comptes ne sont pas activés sur ce serveur (DATABASE_URL ou AUTH_SECRET manquante).');
  const s = await verify(readCookie(request, SESSION));
  if (!s) return null;
  const { exp, ...user } = s;
  return user;
}

export async function requireUser(request) {
  const user = await sessionUser(request);
  if (!user) throw new HttpError(401, "Tu n'es plus connecté : reconnecte-toi dans Réglages → Compte.");
  return user;
}
