// GET /api/watchlist?items=movie:603|tv:1399&providers=8|119
// Pour chaque titre de la liste « à voir » : sur quelles plateformes de l'utilisateur il est inclus
// dans l'abonnement en France (données JustWatch via TMDB). Sert au ticket « De ma liste » et à
// l'onglet « À voir » des réglages. Résultats dans l'ordre reçu.
import { tmdb, handle, json, HttpError } from '../lib/tmdb.js';

const MAX_ITEMS = 150;
const CONCURRENCY = 8; // TMDB limite à ~50 requêtes/s

const ids = (v) => (v ?? '').split(/[|,]/).filter((p) => /^\d+$/.test(p));

export const GET = handle(async (q) => {
  const items = (q.get('items') ?? '')
    .split(/[|,]/)
    .map((s) => s.match(/^(movie|tv):(\d+)$/))
    .filter(Boolean)
    .slice(0, MAX_ITEMS);
  if (!items.length) throw new HttpError(400, 'Aucun titre valide à vérifier.');
  const mine = new Set(ids(q.get('providers')).map(Number));

  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      const [, type, id] = items[i];
      try {
        const d = await tmdb(`/${type}/${id}/watch/providers`);
        const flatrate = d.results?.FR?.flatrate ?? [];
        const providers = flatrate.filter((p) => mine.has(p.provider_id)).map((p) => ({ id: p.provider_id, name: p.provider_name }));
        results[i] = { type, id: Number(id), providers };
      } catch {
        results[i] = { type, id: Number(id), providers: [], error: true }; // un titre introuvable ne bloque pas les autres
      }
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  // Les catalogues bougent peu d'une heure à l'autre.
  return json({ results }, { cache: 'public, max-age=3600, s-maxage=21600' });
});
