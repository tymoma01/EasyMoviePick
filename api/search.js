// GET /api/search?q=dune → films et séries correspondants (pour l'onboarding).
import { tmdb, handle, json, card, HttpError } from '../lib/tmdb.js';

export const GET = handle(async (q) => {
  const query = (q.get('q') ?? '').trim();
  if (query.length < 2) throw new HttpError(400, 'Tape au moins 2 lettres pour chercher.');
  const data = await tmdb('/search/multi', { query, language: 'fr-FR', include_adult: false });
  const results = (data.results ?? [])
    .filter((r) => r.media_type === 'movie' || r.media_type === 'tv')
    // originalTitle / votes : pour retrouver le bon titre lors d'un import de liste (cf. WatchlistTab).
    .map((r) => ({ ...card(r), originalTitle: r.original_title ?? r.original_name, votes: r.vote_count ?? 0 }));
  return json({ results }, { cache: 'public, max-age=3600, s-maxage=86400' });
});
