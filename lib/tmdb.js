// Helpers partagés par les fonctions /api (format Vercel : export GET(request) → Response).

const TMDB = 'https://api.themoviedb.org/3';
export const IMG = 'https://image.tmdb.org/t/p/';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/** Appel TMDB. Accepte une clé v3 (api_key) ou un jeton v4 (Bearer eyJ...). */
export async function tmdb(path, params = {}) {
  const key = process.env.TMDB_TOKEN || process.env.TMDB_API_KEY;
  if (!key) throw new HttpError(500, 'Configuration : TMDB_TOKEN ou TMDB_API_KEY manquante sur le serveur.');
  const url = new URL(TMDB + path);
  const headers = { accept: 'application/json' };
  if (key.startsWith('eyJ')) headers.authorization = `Bearer ${key}`;
  else url.searchParams.set('api_key', key);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
  }
  let res;
  try {
    res = await fetch(url, { headers });
  } catch {
    throw new HttpError(502, 'TMDB (la base de films) est injoignable pour le moment. Réessaie dans un instant.');
  }
  if (!res.ok) throw new HttpError(res.status === 404 ? 404 : 502, tmdbError(res.status));
  return res.json();
}

function tmdbError(status) {
  if (status === 401) return 'Configuration : TMDB refuse la clé (TMDB_TOKEN ou TMDB_API_KEY invalide).';
  if (status === 404) return "Ce titre n'existe pas (ou plus) sur TMDB.";
  if (status === 429) return 'TMDB reçoit trop de demandes : réessaie dans quelques secondes.';
  if (status >= 500) return `TMDB (la base de films) est en panne pour le moment (erreur ${status}). Réessaie plus tard.`;
  return `TMDB a refusé la demande (erreur ${status}).`;
}

export function json(data, { status = 200, cache = 'no-store' } = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': cache },
  });
}

/** Enveloppe un handler (searchParams, request) → Response et transforme les erreurs en JSON. */
export function handle(fn) {
  return async (request) => {
    try {
      return await fn(new URL(request.url).searchParams, request);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, { status: e.status });
      // Erreur imprévue (base, réseau…) : détail complet dans les logs seulement, son message peut
      // contenir des secrets (une erreur Neon recopie la chaîne de connexion, mot de passe compris).
      // L'utilisateur reçoit une explication sûre de la cause quand on la reconnaît.
      console.error(e);
      return json({ error: explain(e) }, { status: 500 });
    }
  };
}

/** Explication d'une erreur imprévue, sans rien recopier de son message. */
function explain(e) {
  const m = `${e?.message ?? ''} ${e?.cause?.message ?? ''} ${e?.cause?.code ?? ''}`;
  if (/not a valid URL/i.test(m)) {
    return 'Configuration : DATABASE_URL est mal formée (guillemets ou espaces en trop ?).';
  }
  if (/password authentication failed/i.test(m)) {
    return 'Configuration : la base refuse le mot de passe de DATABASE_URL (mot de passe changé ?).';
  }
  if (e?.code === '42P01' || /relation .* does not exist/i.test(m)) {
    return "Configuration : les tables n'existent pas dans cette base (exécuter db/schema.sql).";
  }
  if (/ENOTFOUND|EAI_AGAIN|fetch failed|ECONNREFUSED|endpoint.*(not found|disabled)/i.test(m)) {
    return 'La base de données est injoignable (hôte de DATABASE_URL incorrect, ou base en pause).';
  }
  // Un code d'erreur court (ex. 28P01, ECONNRESET) ne contient pas de secret et aide à chercher dans les logs.
  const code = [e?.code, e?.cause?.code].find((c) => typeof c === 'string' && /^[A-Z0-9_]{2,24}$/.test(c));
  return `Erreur du serveur, réessaie dans un instant${code ? ` (code ${code})` : ''}.`;
}

export function parseType(t) {
  if (t !== 'movie' && t !== 'tv') throw new HttpError(400, 'Type inconnu : « movie » (film) ou « tv » (série) attendu.');
  return t;
}

export function positiveInt(v) {
  return /^\d+$/.test(v ?? '') && Number(v) > 0 ? Number(v) : undefined;
}

/** Résumé d'un titre TMDB : vignette pour les grilles et la recherche. */
export function card(r, type = r.media_type) {
  return {
    id: r.id,
    type,
    title: r.title ?? r.name,
    year: (r.release_date || r.first_air_date || '').slice(0, 4) || null,
    poster: r.poster_path ? `${IMG}w342${r.poster_path}` : null,
  };
}

/** Sous-requête de crédits à ajouter à /{type}/{id} (agrégée pour les séries : toutes saisons). */
export const creditsAppend = (type) => (type === 'movie' ? 'credits' : 'aggregate_credits');

/**
 * Ce qui sert aux recommandations : genres, têtes d'affiche, réalisateurs
 * (créateurs pour une série). `d` = réponse /{type}/{id} avec creditsAppend(type).
 */
export function tasteOf(d, type, castSize = 5) {
  const credits = type === 'movie' ? d.credits : d.aggregate_credits;
  const directors =
    type === 'movie'
      ? (credits?.crew ?? []).filter((c) => c.job === 'Director')
      : (d.created_by ?? []);
  return {
    genreIds: (d.genres ?? []).map((g) => g.id),
    cast: (credits?.cast ?? []).slice(0, castSize).map((c) => ({ id: c.id, name: c.name })),
    directors: directors.slice(0, 3).map((c) => ({ id: c.id, name: c.name })),
  };
}
