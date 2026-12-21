// Comptes par identifiant + mot de passe (sans e-mail).
// POST /api/account {action: 'signup', username, password} → crée le compte et connecte ; 409 si l'identifiant est pris.
// POST /api/account {action: 'login', username, password}  → connecte ; 401 si identifiant ou mot de passe faux.
// POST /api/account {action: 'password', password, newPassword} → change le mot de passe du compte connecté ;
//                                                               401 si le mot de passe actuel est faux.
// Mot de passe haché avec scrypt (sel aléatoire). Après 10 échecs, l'identifiant est bloqué 15 min.
import { neon } from '@neondatabase/serverless';
import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { handle, json, HttpError } from '../lib/tmdb.js';
import { authEnabled, sessionCookie, requireUser } from '../lib/auth.js';
import { passwordError, usernameError, MAX_PASSWORD } from '../lib/credentials.js';

const MAX_FAILURES = 10;
const LOCK_MINUTES = 15;
const KEY_LENGTH = 64;

const scryptAsync = promisify(scrypt);
const db = () => neon(process.env.DATABASE_URL);

async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, KEY_LENGTH);
  return `scrypt$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function checkPassword(password, stored) {
  const [, salt, key] = stored.split('$');
  const expected = Buffer.from(key, 'base64');
  const actual = await scryptAsync(password, Buffer.from(salt, 'base64'), expected.length);
  return timingSafeEqual(actual, expected);
}

// Pour qu'un identifiant inconnu prenne autant de temps qu'un mauvais mot de passe.
const DUMMY_HASH = await hashPassword('dummy-password');

export const POST = handle(async (q, request) => {
  if (!authEnabled()) throw new HttpError(503, 'Les comptes ne sont pas activés sur ce serveur (DATABASE_URL ou AUTH_SECRET manquante).');
  let body;
  try {
    body = await request.json();
  } catch {
    throw new HttpError(400, 'Données reçues illisibles (JSON invalide).');
  }
  const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length > MAX_PASSWORD) throw new HttpError(400, `Mot de passe trop long (${MAX_PASSWORD} caractères maximum).`);
  if (body.action === 'signup') return signup(request, username, password);
  if (body.action === 'login') return login(request, username, password);
  if (body.action === 'password') return changePassword(request, password, body.newPassword);
  throw new HttpError(400, 'Action inconnue : « signup », « login » ou « password » attendue.');
});

async function signup(request, username, password) {
  const problem = usernameError(username);
  if (problem) throw new HttpError(400, problem);
  checkNewPassword(password);
  const [row] = await db()`
    insert into users (username, password_hash) values (${username}, ${await hashPassword(password)})
    on conflict (username) do nothing returning username`;
  if (!row) throw new HttpError(409, 'Cet identifiant est déjà pris.');
  return connected(request, username);
}

function checkNewPassword(password) {
  const problem = passwordError(password);
  if (problem) throw new HttpError(400, problem);
}

/** Vérifie le mot de passe (avec blocage après trop d'échecs) ; lève 401 / 429 sinon. */
async function authenticate(username, password) {
  const sql = db();
  const [user] = await sql`select password_hash, failures, locked_until > now() as locked from users where username = ${username}`;
  if (user?.locked) throw new HttpError(429, `Trop d'essais. Réessaie dans ${LOCK_MINUTES} minutes.`);
  const ok = await checkPassword(password, user?.password_hash ?? DUMMY_HASH);
  if (!user || !ok) {
    if (user) {
      await sql`update users set
        failures = case when failures + 1 >= ${MAX_FAILURES} then 0 else failures + 1 end,
        locked_until = case when failures + 1 >= ${MAX_FAILURES} then now() + make_interval(mins => ${LOCK_MINUTES}) else locked_until end
        where username = ${username}`;
    }
    throw new HttpError(401, 'Identifiant ou mot de passe incorrect. Pas encore de compte ? Crée-le avec « Créer un compte ».');
  }
  if (user.failures) await sql`update users set failures = 0 where username = ${username}`;
}

async function login(request, username, password) {
  if (!username) throw new HttpError(400, 'Saisis ton identifiant.');
  if (!password) throw new HttpError(400, 'Saisis ton mot de passe.');
  await authenticate(username, password);
  return connected(request, username);
}

async function changePassword(request, password, newPassword) {
  const { sub } = await requireUser(request);
  const username = sub.replace(/^user:/, '');
  checkNewPassword(newPassword);
  try {
    await authenticate(username, password);
  } catch (e) {
    if (e.status === 401) throw new HttpError(403, 'Mot de passe actuel incorrect.');
    throw e;
  }
  await db()`update users set password_hash = ${await hashPassword(newPassword)} where username = ${username}`;
  return json({ ok: true });
}

async function connected(request, username) {
  return new Response(JSON.stringify({ ok: true }), {
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'set-cookie': await sessionCookie(request, { sub: `user:${username}`, name: username }),
    },
  });
}
