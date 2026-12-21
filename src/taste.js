// Profil de goûts calculé à partir des titres notés (entrées `emp.seen` au statut « aimé » ou « pas aimé »).

export const LIKED = 'aimé';
export const DISLIKED = 'pas aimé';
export const SEEN = 'vu'; // vu, sans avis : écarté du tirage, sans effet sur les goûts
export const isRated = (s) => s.statut === LIKED || s.statut === DISLIKED;

// Les genres TMDB diffèrent entre films et séries : on traduit pour qu'un film noté
// oriente aussi les séries proposées, et inversement. Absent = même id des deux côtés.
const MOVIE_TO_TV = { 28: [10759], 12: [10759], 878: [10765], 14: [10765], 10752: [10768], 53: [80, 9648], 27: [9648] };
const TV_TO_MOVIE = { 10759: [28, 12], 10765: [878, 14], 10768: [10752] };
const MOVIE_ONLY = new Set([10749, 36, 10402, 10770]);
const TV_ONLY = new Set([10762, 10763, 10764, 10766, 10767]);
const DAMPED = { 18: 0.5 }; // « Drame » est partout : il ne doit pas écraser les autres genres.

// Un titre « pas aimé » pèse un peu moins qu'un titre aimé : on ne déteste pas un genre pour un seul film.
const DISLIKE_FACTOR = 0.75;
// Seuil sous lequel une personne fait écarter un titre : un réalisateur pas aimé (−3), ou une tête
// d'affiche présente dans deux titres pas aimés, et pas compensé par des titres aimés.
const REPEL_AT = -3;

function mapGenre(id, from, to) {
  if (from === to) return [id];
  if (from === 'movie') return MOVIE_TO_TV[id] ?? (MOVIE_ONLY.has(id) ? [] : [id]);
  return TV_TO_MOVIE[id] ?? (TV_ONLY.has(id) ? [] : [id]);
}

/**
 * Pour `type` : genres préférés et à éviter, personnes préférées ; et pour chaque personne,
 * son score net et les titres aimés où elle apparaît (pour expliquer une recommandation).
 */
export function tasteProfile(rated, type) {
  const genres = new Map();
  const people = new Map(); // id → { id, name, weight, titles: [] }
  const addPerson = (p, weight, title, liked = weight > 0) => {
    const e = people.get(p.id) ?? { id: p.id, name: p.name, weight: 0, titles: [] };
    e.weight += weight;
    if (title && liked && !e.titles.includes(title)) e.titles.push(title);
    people.set(p.id, e);
  };

  // Une saga notée d'un coup compte comme un seul titre : ses genres sont moyennés, et chaque
  // personne n'y compte qu'une fois, à sa plus forte contribution (un réalisateur d'une saga
  // pas aimée reste à −3, comme pour un film seul).
  const groups = new Map();
  rated.forEach((it, i) => {
    const k = it.saga ? `saga:${it.saga}` : i;
    groups.set(k, [...(groups.get(k) ?? []), it]);
  });

  for (const group of groups.values()) {
    const share = 1 / group.length;
    const contrib = new Map(); // personne → { p, weight, titles }
    const credit = (p, weight, title) => {
      const e = contrib.get(p.id) ?? { p, weight: 0, titles: [] };
      if (Math.abs(weight) > Math.abs(e.weight)) e.weight = weight;
      e.titles.push(title);
      contrib.set(p.id, e);
    };
    for (const it of group) {
      const sign = it.statut === LIKED ? 1 : it.statut === DISLIKED ? -DISLIKE_FACTOR : 0;
      if (!sign) continue;
      for (const g of it.genreIds ?? []) {
        for (const m of mapGenre(g, it.type, type)) genres.set(m, (genres.get(m) ?? 0) + share * sign * (DAMPED[m] ?? 1));
      }
      const s = Math.sign(sign);
      for (const d of it.directors ?? []) credit(d, 3 * s, it.titre);
      (it.cast ?? []).forEach((c, i) => credit(c, (i < 3 ? 2 : 1) * s, it.titre));
    }
    for (const { p, weight, titles } of contrib.values()) {
      for (const t of titles) addPerson(p, 0, t, weight > 0);
      addPerson(p, weight, null);
    }
  }

  const byScore = [...genres.entries()].sort((a, b) => b[1] - a[1]);
  const liked = byScore.filter(([, w]) => w > 0).slice(0, 4).map(([id]) => id);
  const avoid = byScore.filter(([, w]) => w <= -0.5).reverse().slice(0, 4).map(([id]) => id);
  return {
    genres: liked,
    avoidGenres: avoid,
    people: [...people.values()]
      .filter((p) => p.weight > 0)
      .sort((a, b) => b.weight - a.weight)
      .slice(0, 15)
      .map((p) => p.id),
    peopleById: people,
    genreSet: new Set(liked),
  };
}

/** Personnes de `d` (réponse /api/details) qu'on n'aime pas assez pour écarter le titre. */
export function repelledBy(d, profile) {
  if (!profile || !d.cast) return [];
  const credits = [...d.directors, ...d.cast.slice(0, 3)];
  return credits.filter((p) => (profile.peopleById.get(p.id)?.weight ?? 0) <= REPEL_AT);
}

/** Raisons lisibles pour lesquelles `d` (réponse /api/details) colle aux goûts. */
export function whyForYou(d, profile) {
  if (!profile || !d.cast) return [];
  const reasons = [];
  const like = (p) => (profile.peopleById.get(p.id)?.weight ?? 0) > 0;
  const said = new Set();
  const mention = (p) => {
    said.add(p.id);
    const others = profile.peopleById.get(p.id).titles.filter((t) => t !== d.title);
    return others.length ? `${p.name} (${others[0]})` : p.name;
  };

  const directors = d.directors.filter(like);
  if (directors.length) {
    reasons.push(`${d.type === 'movie' ? 'Réalisé par' : 'Créé par'} ${directors.slice(0, 2).map(mention).join(' et ')}`);
  }
  const cast = d.cast.filter((p) => like(p) && !said.has(p.id));
  if (cast.length) reasons.push(`Avec ${cast.slice(0, 2).map(mention).join(' et ')}`);

  if (!reasons.length) {
    const genres = d.genreIds
      .map((id, i) => (profile.genreSet.has(id) ? d.genres[i] : null))
      .filter(Boolean);
    if (genres.length) reasons.push(`Dans tes genres : ${genres.slice(0, 2).join(', ')}`);
  }
  return reasons;
}

/** Données de goût à garder sur une entrée notée, depuis une réponse /api/details ou /api/taste. */
export const tasteFields = (d) => ({
  genreIds: d.genreIds ?? [],
  cast: (d.cast ?? []).slice(0, 5),
  directors: d.directors ?? [],
});
