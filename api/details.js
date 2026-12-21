// GET /api/details?type=movie|tv&id=123
// Détail TMDB (FR) + ID IMDb + plateformes FR + crédits en un seul appel, puis notes OMDb.
import { tmdb, handle, json, parseType, positiveInt, HttpError, IMG, tasteOf, creditsAppend } from '../lib/tmdb.js';

export const GET = handle(async (q) => {
  const type = parseType(q.get('type'));
  const id = positiveInt(q.get('id'));
  if (!id) throw new HttpError(400, 'Titre invalide : identifiant TMDB manquant ou incorrect.');

  const d = await tmdb(`/${type}/${id}`, {
    language: 'fr-FR',
    append_to_response: `external_ids,watch/providers,${creditsAppend(type)}`,
  });
  const imdbId = d.external_ids?.imdb_id || d.imdb_id || null;
  const fr = d['watch/providers']?.results?.FR ?? {};
  const omdb = imdbId ? await fetchOmdb(imdbId) : {};

  return json(
    {
      id: d.id,
      type,
      title: d.title ?? d.name,
      originalTitle: d.original_title ?? d.original_name,
      year: (d.release_date || d.first_air_date || '').slice(0, 4) || null,
      runtime: type === 'movie' ? d.runtime || null : d.episode_run_time?.[0] || null,
      seasons: d.number_of_seasons ?? null,
      episodes: d.number_of_episodes ?? null,
      genres: (d.genres ?? []).map((g) => g.name),
      // genreIds, cast, directors : pour expliquer la recommandation
      ...tasteOf(d, type, 10),
      overview: d.overview || null,
      tagline: d.tagline || null,
      poster: d.poster_path ? `${IMG}w500${d.poster_path}` : null,
      backdrop: d.backdrop_path ? `${IMG}w1280${d.backdrop_path}` : null,
      imdbId,
      ratings: {
        tmdb: d.vote_count ? { value: Math.round(d.vote_average * 10) / 10, count: d.vote_count } : null,
        ...omdb,
      },
      providers: (fr.flatrate ?? []).map((p) => ({
        id: p.provider_id,
        name: p.provider_name,
        logo: p.logo_path ? `${IMG}w92${p.logo_path}` : null,
      })),
      // Lien TMDB "où regarder" (données JustWatch)
      watchLink: fr.link ?? null,
    },
    { cache: 'public, max-age=3600, s-maxage=86400' },
  );
});

/** Notes IMDb / Rotten Tomatoes / Metacritic. Ne fait jamais échouer la requête. */
async function fetchOmdb(imdbId) {
  const key = process.env.OMDB_API_KEY;
  if (!key) return {};
  try {
    const url = `https://www.omdbapi.com/?i=${encodeURIComponent(imdbId)}&apikey=${encodeURIComponent(key)}`;
    const o = await (await fetch(url)).json();
    if (o.Response === 'False') return {};
    const src = (name) => o.Ratings?.find((r) => r.Source === name)?.Value ?? null;
    return {
      imdb: o.imdbRating && o.imdbRating !== 'N/A' ? o.imdbRating : null,
      rottenTomatoes: src('Rotten Tomatoes'),
      metacritic: o.Metascore && o.Metascore !== 'N/A' ? o.Metascore : null,
    };
  } catch (e) {
    console.error('OMDb', e.message);
    return {};
  }
}
