// GET /api/suggestions?type=movie|tv&page=1 → les titres les plus connus (les plus notés sur TMDB),
// pour cocher rapidement ce qu'on a aimé à l'onboarding. Une page d'ici = 2 pages TMDB (40 titres),
// pour que le défilement infini charge rarement.
// Films : les sagas (collections TMDB) sont regroupées en une seule tuile
// { kind: 'saga', id, title, poster, year, parts: [card…] } placée au rang de leur film le plus connu.
import { tmdb, handle, json, card, parseType, positiveInt, IMG } from '../lib/tmdb.js';

const PER_CALL = 2;
const MAX_TMDB_PAGES = 50; // ~1000 titres : au-delà, la recherche est plus rapide

// Caches mémoire (vivent tant que l'instance serverless reste chaude).
const collectionOf = new Map(); // id film → id collection | null
const collections = new Map(); // id collection → tuile saga | null

export const GET = handle(async (q) => {
  const type = parseType(q.get('type'));
  const page = Math.min(positiveInt(q.get('page')) ?? 1, MAX_TMDB_PAGES / PER_CALL);
  const first = (page - 1) * PER_CALL + 1;
  const pages = await Promise.all(
    Array.from({ length: PER_CALL }, (_, i) =>
      tmdb(`/discover/${type}`, {
        language: 'fr-FR',
        sort_by: 'vote_count.desc',
        include_adult: false,
        page: first + i,
      }),
    ),
  );
  const total = Math.min(pages[0].total_pages ?? 0, MAX_TMDB_PAGES);
  let results = pages.flatMap((p) => p.results ?? []).map((r) => card(r, type));
  if (type === 'movie') results = await groupSagas(results);
  return json(
    { results, page, hasMore: first + PER_CALL - 1 < total },
    { cache: 'public, max-age=86400, s-maxage=86400' },
  );
});

async function groupSagas(cards) {
  // /discover ne dit pas à quelle collection appartient un film : il faut sa fiche.
  await Promise.all(
    cards
      .filter((c) => !collectionOf.has(c.id))
      .map(async (c) => {
        try {
          const d = await tmdb(`/movie/${c.id}`, { language: 'fr-FR' });
          collectionOf.set(c.id, d.belongs_to_collection?.id ?? null);
        } catch {
          collectionOf.set(c.id, null);
        }
      }),
  );
  const ids = [...new Set(cards.map((c) => collectionOf.get(c.id)).filter(Boolean))];
  await Promise.all(ids.filter((id) => !collections.has(id)).map(loadCollection));

  const out = [];
  const shown = new Set();
  for (const c of cards) {
    const saga = collections.get(collectionOf.get(c.id));
    if (!saga) out.push(c);
    else if (!shown.has(saga.id)) {
      shown.add(saga.id);
      out.push(saga);
    }
  }
  return out;
}

async function loadCollection(id) {
  try {
    const d = await tmdb(`/collection/${id}`, { language: 'fr-FR' });
    const today = new Date().toISOString().slice(0, 10);
    const parts = (d.parts ?? [])
      .filter((p) => p.release_date && p.release_date <= today) // pas les films à venir
      .sort((a, b) => a.release_date.localeCompare(b.release_date))
      .map((p) => card(p, 'movie'));
    if (parts.length < 2) return collections.set(id, null);
    collections.set(id, {
      kind: 'saga',
      id,
      type: 'movie',
      title: sagaName(d.name),
      poster: d.poster_path ? `${IMG}w342${d.poster_path}` : parts[0].poster,
      year: parts[0].year,
      parts,
    });
  } catch {
    collections.set(id, null);
  }
}

/** « Harry Potter - Saga », « Collection Star Wars » → « Harry Potter », « Star Wars ». */
const sagaName = (name = '') =>
  name
    .replace(/\s*[-–:]\s*(la\s+)?(saga|collection|trilogie)$/i, '')
    .replace(/^(la\s+)?(saga|collection|trilogie)\s+/i, '')
    .replace(/\s+(saga|collection)$/i, '')
    .trim() || name;
