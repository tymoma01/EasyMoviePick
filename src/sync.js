// Compte (optionnel, identifiant + mot de passe) et synchronisation du localStorage avec Neon (via /api/profile).
// Le localStorage reste la source de vérité de l'app. Sans compte, tout reste sur l'appareil ;
// connecté, on pousse tout l'état après chaque changement et on le récupère au démarrage.
// Sans DATABASE_URL ni AUTH_SECRET côté serveur, les comptes ne sont pas proposés.
import { request } from './lib.js';

const SYNCED_KEYS = ['emp.type', 'emp.providers', 'emp.filters', 'emp.seen', 'emp.onboarded', 'emp.draw', 'emp.watchlist'];
const ACCOUNT_KEY = 'emp.account'; // `sub` du compte auquel appartiennent les données locales
const DIRTY_KEY = 'emp.dirty'; // changements locaux pas encore envoyés
const PUSH_DELAY = 1500;

let available = false; // les comptes sont configurés côté serveur
let user = null; // { sub, name } si connecté
let syncError = null; // dernier échec de sauvegarde ou de chargement, affiché dans Réglages → Compte
let timer;

export const authAvailable = () => available;
export const currentUser = () => user;
export const lastSyncError = () => syncError;

const postJson = (path, body) =>
  request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });

/**
 * Connexion ou création de compte par identifiant + mot de passe (`action` : 'login' | 'signup').
 * Lève une erreur lisible si ça échoue ; sinon recharge l'app, qui récupère le profil (cf. initSync).
 */
export async function passwordAuth(action, username, password) {
  await postJson('/api/account', { action, username, password });
  location.assign('/');
}

/** Change le mot de passe du compte connecté. Lève une erreur lisible si ça échoue. */
export async function changePassword(password, newPassword) {
  await postJson('/api/account', { action: 'password', password, newPassword });
}

function snapshot() {
  const data = {};
  for (const k of SYNCED_KEYS) {
    const v = localStorage.getItem(k);
    if (v !== null) data[k] = JSON.parse(v);
  }
  return data;
}

function apply(data) {
  for (const k of SYNCED_KEYS) {
    if (k in data) localStorage.setItem(k, JSON.stringify(data[k]));
    else localStorage.removeItem(k);
  }
}

/** Envoie tout l'état. Renvoie true si c'est enregistré ; sinon `syncError` dit pourquoi. */
async function push() {
  try {
    await request('/api/profile', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: snapshot() }),
    });
    localStorage.removeItem(DIRTY_KEY);
    syncError = null;
    return true;
  } catch (e) {
    // DIRTY_KEY reste posé : on renverra au prochain changement ou au prochain démarrage.
    syncError = `Tes derniers changements ne sont pas encore sauvegardés en ligne : ${e.message}`;
    return false;
  }
}

/** À appeler après chaque écriture d'une clé synchronisée. */
export function scheduleSync(key) {
  // Sans compte sur cet appareil, rien à envoyer (même hors ligne, ACCOUNT_KEY reste posé).
  if (!SYNCED_KEYS.includes(key) || !localStorage.getItem(ACCOUNT_KEY)) return;
  localStorage.setItem(DIRTY_KEY, '1');
  if (!user) return;
  clearTimeout(timer);
  timer = setTimeout(push, PUSH_DELAY);
}

/**
 * Au démarrage, avant le rendu : qui est connecté, et son profil dans le localStorage.
 * - Première connexion sur cet appareil : le compte l'emporte s'il a déjà des données,
 *   sinon il reprend celles de l'appareil.
 * - Ensuite, des changements locaux non envoyés l'emportent (ils sont poussés à la place).
 * Ne bloque jamais plus de `timeoutMs` : au pire l'app démarre avec l'état local.
 */
export async function initSync(timeoutMs = 2500) {
  const hadAccount = !!localStorage.getItem(ACCOUNT_KEY);
  let res;
  try {
    res = await fetch('/api/profile', { signal: AbortSignal.timeout(timeoutMs) });
  } catch {
    // réseau lent ou absent : on démarre sur l'état local
    if (hadAccount) syncError = 'Hors ligne : tes données en ligne seront récupérées à la prochaine ouverture avec internet.';
    return;
  }
  if (res.status === 503) return; // comptes pas configurés côté serveur
  available = true;
  try {
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      throw new Error(body?.error ?? `erreur ${res.status}`);
    }
    const { user: u, data } = await res.json();
    if (!u) return;
    user = u;
    const owner = localStorage.getItem(ACCOUNT_KEY);
    if (owner !== u.sub) {
      localStorage.setItem(ACCOUNT_KEY, u.sub);
      localStorage.removeItem(DIRTY_KEY);
      if (data) apply(data);
      else if (owner) apply({}); // données d'un autre compte : on repart de zéro
      else if (Object.keys(snapshot()).length) push();
      return;
    }
    if (localStorage.getItem(DIRTY_KEY) || !data) push();
    else apply(data);
  } catch (e) {
    syncError = `Impossible de récupérer ton compte, l'app utilise les données de cet appareil : ${e.message}`;
  }
}

/** Envoie ce qui reste, se déconnecte et efface les données de l'appareil. */
/**
 * Envoie ce qui reste, se déconnecte et efface les données de l'appareil.
 * Lève une erreur si des changements n'ont pas pu être sauvegardés (sauf `force`) ou si la
 * déconnexion échoue : rien n'est effacé dans ce cas.
 */
export async function logout({ force = false } = {}) {
  clearTimeout(timer);
  if (user && localStorage.getItem(DIRTY_KEY) && !(await push()) && !force) {
    const err = new Error(`${syncError} Si tu te déconnectes maintenant, ces changements seront perdus.`);
    err.unsaved = true;
    throw err;
  }
  try {
    await request('/api/logout', { method: 'POST' });
  } catch (e) {
    throw new Error(`La déconnexion a échoué : ${e.message}`);
  }
  apply({});
  localStorage.removeItem(ACCOUNT_KEY);
  localStorage.removeItem(DIRTY_KEY);
  location.assign('/');
}
