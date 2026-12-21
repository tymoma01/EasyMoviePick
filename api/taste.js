// GET /api/taste?items=movie:603|tv:1399 → genres, acteurs principaux et réalisateurs de chaque titre.
// Appelé une fois à la fin de l'onboarding pour les titres aimés.
import { tmdb, handle, json, tasteOf, creditsAppend, HttpError } from '../lib/tmdb.js';

const MAX_ITEMS = 60;

export const GET = handle(async (q) => {
  const items = (q.get('items') ?? '')
    .split(/[|,]/)
    .map((s) => s.match(/^(movie|tv):(\d+)$/))
    .filter(Boolean)
    .slice(0, MAX_ITEMS);
  if (!items.length) throw new HttpError(400, 'Aucun titre valide à analyser.');

  const results = await Promise.all(
    items.map(async ([, type, id]) => {
      try {
        const d = await tmdb(`/${type}/${id}`, { language: 'fr-FR', append_to_response: creditsAppend(type) });
        return { type, id: Number(id), ...tasteOf(d, type) };
      } catch {
        return null; // un titre introuvable ne bloque pas les autres
      }
    }),
  );
  return json({ results: results.filter(Boolean) }, { cache: 'public, max-age=86400, s-maxage=86400' });
});
