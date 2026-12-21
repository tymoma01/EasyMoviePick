// Compte (optionnel, identifiant + mot de passe) et synchronisation du localStorage avec Neon (via /api/profile).
// Le localStorage reste la source de vérité de l'app. Sans compte, tout reste sur l'appareil ;
// connecté, on pousse tout l'état après chaque changement et on le récupère au démarrage.
// Sans DATABASE_URL ni AUTH_SECRET côté serveur, les comptes ne sont pas proposés.

const SYNCED_KEYS = ['emp.type', 'emp.providers', 'emp.filters', 'emp.seen', 'emp.onboarded'];
const ACCOUNT_KEY = 'emp.account'; // `sub` du compte auquel appartiennent les données locales
const DIRTY_KEY = 'emp.dirty'; // changements locaux pas encore envoyés
const PUSH_DELAY = 1500;

let available = false; // les comptes sont configurés côté serveur
let user = null; // { sub, name } si connecté
let timer;

export const authAvailable = () => available;
export const currentUser = () => user;

/**
 * Connexion ou création de compte par identifiant + mot de passe (`action` : 'login' | 'signup').
 * Lève une erreur lisible si ça échoue ; sinon recharge l'app, qui récupère le profil (cf. initSync).
 */
export async function passwordAuth(action, username, password) {
  const res = await fetch('/api/account', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action, username, password }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Erreur ${res.status}`);
  location.assign('/');
}

/** Change le mot de passe du compte connecté. Lève une erreur lisible si ça échoue. */
export async function changePassword(password, newPassword) {
  const res = await fetch('/api/account', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'password', password, newPassword }),
  });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `Erreur ${res.status}`);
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

async function push() {
  try {
    const res = await fetch('/api/profile', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ data: snapshot() }),
    });
    if (res.ok) localStorage.removeItem(DIRTY_KEY);
    if (res.status === 401) user = null;
  } catch {
    // hors ligne : DIRTY_KEY reste posé, on renverra au prochain démarrage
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
  try {
    const res = await fetch('/api/profile', { signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) return; // 503 : pas de connexion configurée
    available = true;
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
  } catch {
    // réseau lent ou absent : on démarre sur l'état local
  }
}

/** Envoie ce qui reste, se déconnecte et efface les données de l'appareil. */
export async function logout() {
  clearTimeout(timer);
  if (user && localStorage.getItem(DIRTY_KEY)) await push();
  await fetch('/api/logout', { method: 'POST' }).catch(() => {});
  apply({});
  localStorage.removeItem(ACCOUNT_KEY);
  localStorage.removeItem(DIRTY_KEY);
  location.assign('/');
}
