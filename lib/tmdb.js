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
  if (!key) throw new HttpError(500, 'TMDB_TOKEN ou TMDB_API_KEY manquante côté serveur');
  const url = new URL(TMDB + path);
  const headers = { accept: 'application/json' };
  if (key.startsWith('eyJ')) headers.authorization = `Bearer ${key}`;
  else url.searchParams.set('api_key', key);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, v);
  }
  const res = await fetch(url, { headers });
  if (!res.ok) throw new HttpError(502, `TMDB a répondu ${res.status}`);
  return res.json();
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
      // Erreur imprévue (base, réseau…) : détail dans les logs seulement, son message peut contenir
      // des secrets (une erreur Neon recopie la chaîne de connexion, mot de passe compris).
      console.error(e);
      return json({ error: 'Erreur du serveur, réessaie dans un instant.' }, { status: 500 });
    }
  };
}

export function parseType(t) {
  if (t !== 'movie' && t !== 'tv') throw new HttpError(400, 'type doit valoir movie ou tv');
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
