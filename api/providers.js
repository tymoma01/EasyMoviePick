// GET /api/providers → plateformes disponibles en France (films + séries fusionnés).
import { tmdb, handle, json, IMG } from '../lib/tmdb.js';

export const GET = handle(async () => {
  const [movie, tv] = await Promise.all([
    tmdb('/watch/providers/movie', { watch_region: 'FR', language: 'fr-FR' }),
    tmdb('/watch/providers/tv', { watch_region: 'FR', language: 'fr-FR' }),
  ]);
  const byId = new Map();
  for (const p of [...(movie.results ?? []), ...(tv.results ?? [])]) {
    if (byId.has(p.provider_id)) continue;
    byId.set(p.provider_id, {
      id: p.provider_id,
      name: p.provider_name,
      logo: p.logo_path ? `${IMG}w92${p.logo_path}` : null,
      priority: p.display_priorities?.FR ?? p.display_priority ?? 999,
    });
  }
  const results = [...byId.values()].sort((a, b) => a.priority - b.priority);
  return json({ results }, { cache: 'public, max-age=86400, s-maxage=86400' });
});
