// GET /api/random?type=movie|tv&providers=8|119|337&minRating=7&maxRuntime=120&withGenres=35|27&fromYear=1990&toYear=1999
//   &genres=878|53&people=525|6193&avoidGenres=27&flavor=classic|niche|easy&withoutGenres=99|10751&noAnime=1
// `withoutGenres` / `noAnime` : exclusions permanentes des réglages (jamais proposés).
// `flavor` restreint le tirage à un profil : un classique, une pépite peu connue, un titre facile à regarder.
// `withGenres` / `fromYear` / `toYear` filtrent strictement (une « envie » ponctuelle : un des genres, sortie dans la période).
// Renvoie ~20 à 60 candidats, à parts égales entre les plateformes, ordonnés du plus au moins probable.
// Sans goûts : une page TMDB aléatoire. Avec `genres` (ordre = préférence) et `people` (films
// uniquement : TMDB ne filtre pas les séries par personne), on ajoute des pages « du même genre »
// et « avec les mêmes personnes », puis un tirage pondéré favorise ce qui colle aux goûts
// tout en laissant sa chance au hasard. `avoidGenres` (genres pas aimés) divise le poids, sans exclure.
// Le client écarte les « déjà vus » et pioche dans l'ordre.
import { tmdb, handle, json, parseType, positiveInt, HttpError, IMG } from '../lib/tmdb.js';

const MAX_PAGE = 500; // plafond TMDB sur /discover
const TASTE_PAGES = 25; // pages « goûts » : on reste dans les 500 plus populaires
const PEOPLE_BONUS = 3;
const AVOID_PENALTY = 3; // un genre pas aimé divise le poids par 4
const MAX_PROVIDERS = 5; // au-delà, 5 plateformes tirées au hasard par requête (quota TMDB)

const ANIME_KEYWORD = 210024; // mot-clé TMDB « anime »
const ANIMATION = 16;
// TMDB n'a pas de genre « animé » : mot-clé anime, et par sécurité animation en japonais.
const isAnime = (r) => r.original_language === 'ja' && (r.genre_ids ?? []).includes(ANIMATION);

const shuffle = (a) => a.map((v) => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(([, v]) => v);
const ids = (v) => (v ?? '').split(/[|,]/).filter((p) => /^\d+$/.test(p));

export const GET = handle(async (q) => {
  const type = parseType(q.get('type'));
  const providers = ids(q.get('providers'));
  if (!providers.length) throw new HttpError(400, 'Choisis au moins une plateforme dans les réglages.');
  const genres = ids(q.get('genres')).slice(0, 5);
  const people = type === 'movie' ? ids(q.get('people')).slice(0, 15) : [];
  const avoid = new Set(ids(q.get('avoidGenres')).slice(0, 5).map(Number));
  const withGenres = ids(q.get('withGenres'));
  const fromYear = positiveInt(q.get('fromYear'));
  const toYear = positiveInt(q.get('toYear'));
  const dateField = type === 'movie' ? 'primary_release_date' : 'first_air_date';

  const params = {
    watch_region: 'FR',
    with_watch_providers: providers.join('|'),
    with_watch_monetization_types: 'flatrate',
    language: 'fr-FR',
    include_adult: false,
    'vote_count.gte': 100,
    'vote_average.gte': positiveInt(q.get('minRating')),
    'with_runtime.lte': type === 'movie' ? positiveInt(q.get('maxRuntime')) : undefined,
    with_genres: withGenres.join('|') || undefined,
    [`${dateField}.gte`]: fromYear ? `${fromYear}-01-01` : undefined,
    [`${dateField}.lte`]: toYear ? `${toYear}-12-31` : undefined,
  };
  applyFlavor(q.get('flavor'), type, params, { dateField, withGenres, period: fromYear || toYear });
  const excluded = ids(q.get('withoutGenres'));
  const noAnime = q.get('noAnime') === '1';
  if (excluded.length) {
    params.without_genres = [...new Set([...(params.without_genres?.split(',') ?? []), ...excluded])].join(',');
  }
  if (noAnime) params.without_keywords = ANIME_KEYWORD;

  const fetchPages = (p) =>
    Promise.all([
      randomPage(type, p, MAX_PAGE),
      people.length ? randomPage(type, { ...p, with_people: people.join('|') }, TASTE_PAGES) : null,
      // Avec un filtre de genres strict, la page « goûts par genre » l'écraserait : la pondération suffit.
      genres.length && !withGenres.length ? randomPage(type, { ...p, with_genres: genres.slice(0, 3).join('|') }, TASTE_PAGES) : null,
    ]);
  // Une série de pages par plateforme : chacune apporte autant de candidats, sinon le plus gros
  // catalogue (Netflix) écrase les autres. Le tirage pondéré choisit ensuite les meilleurs, toutes confondues.
  const picked = shuffle(providers).slice(0, MAX_PROVIDERS);
  const perProvider = await Promise.all(picked.map((id) => fetchPages({ ...params, with_watch_providers: id })));
  const [random, byPeople, byGenre] = [0, 1, 2].map((i) => perProvider.flatMap((pages) => pages[i] ?? []));

  // Poids d'un genre : le 1er préféré vaut genres.length, le dernier 1.
  const genreWeight = new Map(genres.map((g, i) => [Number(g), genres.length - i]));
  const peopleIds = new Set((byPeople ?? []).map((r) => r.id));
  const byId = new Map();
  for (const r of [...(byPeople ?? []), ...(byGenre ?? []), ...random]) {
    if (byId.has(r.id) || (noAnime && isAnime(r))) continue;
    const g = (r.genre_ids ?? []).reduce((s, id) => s + (genreWeight.get(id) ?? 0), 0);
    const avoided = (r.genre_ids ?? []).filter((id) => avoid.has(id)).length;
    const weight = (1 + g + (peopleIds.has(r.id) ? PEOPLE_BONUS : 0)) / (1 + AVOID_PENALTY * avoided);
    byId.set(r.id, {
      // Tirage pondéré sans remise (Efraimidis–Spirakis) : trier par u^(1/poids) décroissant.
      key: Math.random() ** (1 / weight),
      id: r.id,
      title: r.title ?? r.name,
      poster: r.poster_path ? `${IMG}w342${r.poster_path}` : null,
    });
  }
  const results = [...byId.values()].sort((a, b) => b.key - a.key).map(({ key, ...r }) => r);
  return json({ results });
});

const YEAR = new Date().getFullYear();
const max = (a, b) => Math.max(a ?? 0, b);
const min = (a, b) => (a ? Math.min(a, b) : b);
const EASY = {
  movie: { with: [35, 16, 10751, 12, 28, 10749], without: [27, 10752, 99, 36, 53] },
  tv: { with: [35, 10751], without: [99, 10768, 80, 9648, 10762] },
};
// Une pépite reste un film ou une série de fiction pour adultes (sans documentaire, ni téléfilm, ni jeunesse).
const NICHE_WITHOUT = { movie: [99, 10770], tv: [99, 10762, 10763, 10764, 10767] };
const without = (list, withGenres) => {
  const wanted = new Set(withGenres.map(Number));
  return list.filter((g) => !wanted.has(g)).join(',') || undefined;
};

/**
 * Profil du tirage, ajouté par-dessus les filtres (l'« envie » de l'utilisateur garde la main) :
 * - classic : très connu, très bien noté, et qui a fait ses preuves (pas une sortie récente) ;
 * - niche : très bien noté mais peu de votes ;
 * - easy : genres légers, plutôt populaire, film court ou épisodes courts.
 */
function applyFlavor(flavor, type, p, { dateField, withGenres, period }) {
  const movie = type === 'movie';
  if (flavor === 'classic') {
    p['vote_count.gte'] = movie ? 2000 : 3000;
    p['vote_average.gte'] = max(p['vote_average.gte'], movie ? 7.5 : 8);
    if (!period) p[`${dateField}.lte`] = `${YEAR - (movie ? 10 : 5)}-12-31`;
  } else if (flavor === 'niche') {
    p['vote_count.gte'] = movie ? 50 : 30;
    p['vote_count.lte'] = movie ? 800 : 200;
    p['vote_average.gte'] = max(p['vote_average.gte'], movie ? 7 : 7.5);
    // Une sortie récente a peu de votes sans être confidentielle : on attend qu'elle ait eu sa chance.
    if (!period) p[`${dateField}.lte`] = `${YEAR - 2}-12-31`;
    p.without_genres = without(NICHE_WITHOUT[type], withGenres);
  } else if (flavor === 'easy') {
    const easy = EASY[type];
    p['vote_count.gte'] = movie ? 300 : 200;
    p['vote_average.gte'] = max(p['vote_average.gte'], 6.5);
    p['with_runtime.lte'] = min(p['with_runtime.lte'], movie ? 110 : 50);
    if (!withGenres.length) p.with_genres = easy.with.join('|');
    p.without_genres = without(easy.without, withGenres);
  }
}

/** Une page au hasard parmi les `maxPages` premières pages de /discover. */
async function randomPage(type, params, maxPages) {
  const first = await tmdb(`/discover/${type}`, params);
  const total = Math.min(first.total_pages ?? 0, maxPages);
  if (!total) return [];
  const page = 1 + Math.floor(Math.random() * total);
  const data = page === 1 ? first : await tmdb(`/discover/${type}`, { ...params, page });
  return data.results ?? [];
}
