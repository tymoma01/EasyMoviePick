// GET /api/search?q=dune → films et séries correspondants (pour l'onboarding).
import { tmdb, handle, json, card, HttpError } from '../lib/tmdb.js';

export const GET = handle(async (q) => {
  const query = (q.get('q') ?? '').trim();
  if (query.length < 2) throw new HttpError(400, 'Tape au moins 2 lettres pour chercher.');
  const data = await tmdb('/search/multi', { query, language: 'fr-FR', include_adult: false });
  const results = (data.results ?? [])
    .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
    .map((r) => card(r));
  return json({ results }, { cache: 'public, max-age=3600, s-maxage=86400' });
});
