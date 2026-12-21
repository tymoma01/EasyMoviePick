import { useCallback, useState } from 'react';
import { scheduleSync } from './sync.js';

/** useState persisté dans localStorage, synchronisé avec Neon si la base est configurée (cf. sync.js). */
export function useLocalStorage(key, initial) {
  const [value, setValue] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? initial;
    } catch {
      return initial;
    }
  });
  const set = useCallback(
    (next) =>
      setValue((prev) => {
        const v = typeof next === 'function' ? next(prev) : next;
        localStorage.setItem(key, JSON.stringify(v));
        scheduleSync(key);
        return v;
      }),
    [key],
  );
  return [value, set];
}

export async function api(path, params = {}) {
  const res = await fetch(`${path}?${new URLSearchParams(params)}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Erreur ${res.status}`);
  return data;
}

export const itemKey = (type, id) => `${type}:${id}`;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function preloadImage(src) {
  if (!src) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = img.onerror = resolve;
    img.src = src;
  });
}

export function formatRuntime(min) {
  if (!min) return null;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`;
}

export const DEFAULT_PROVIDERS = [8, 119, 337]; // Netflix, Prime Video, Disney+

/**
 * Thèmes proposés pour une « envie ». TMDB n'a pas les mêmes genres pour les films et les séries :
 * `tv: null` = n'existe pas côté séries (le thème est alors masqué), et Action/Aventure,
 * Fantastique/SF partagent un même genre série.
 */
export const GENRES = [
  { key: 'action', label: 'Action', movie: 28, tv: 10759 },
  { key: 'aventure', label: 'Aventure', movie: 12, tv: 10759 },
  { key: 'animation', label: 'Animation', movie: 16, tv: 16 },
  { key: 'comedie', label: 'Comédie', movie: 35, tv: 35 },
  { key: 'policier', label: 'Policier', movie: 80, tv: 80 },
  { key: 'documentaire', label: 'Documentaire', movie: 99, tv: 99 },
  { key: 'drame', label: 'Drame', movie: 18, tv: 18 },
  { key: 'famille', label: 'Famille', movie: 10751, tv: 10751 },
  { key: 'fantastique', label: 'Fantastique', movie: 14, tv: 10765 },
  { key: 'sf', label: 'Science-fiction', movie: 878, tv: 10765 },
  { key: 'horreur', label: 'Horreur', movie: 27, tv: null },
  { key: 'thriller', label: 'Thriller', movie: 53, tv: null },
  { key: 'mystere', label: 'Mystère', movie: 9648, tv: 9648 },
  { key: 'romance', label: 'Romance', movie: 10749, tv: null },
  { key: 'histoire', label: 'Histoire', movie: 36, tv: null },
  { key: 'guerre', label: 'Guerre', movie: 10752, tv: 10768 },
  { key: 'western', label: 'Western', movie: 37, tv: 37 },
];

/**
 * Décennies du filtre « Époque ». On choisit une plage continue (TMDB n'accepte qu'un intervalle
 * de dates) : `filters.period` vaut `debut-fin`, bornes incluses, vides = ouvertes.
 */
export const DECADES = [
  { label: 'Avant 1950', from: '', to: '1949' },
  ...[1950, 1960, 1970, 1980, 1990].map((d) => ({ label: `Années ${String(d).slice(2)}`, from: `${d}`, to: `${d + 9}` })),
  { label: 'Années 2000', from: '2000', to: '2009' },
  { label: 'Années 2010', from: '2010', to: '2019' },
  { label: 'Depuis 2020', from: '2020', to: '' },
];

/** Indices [premier, dernier] des décennies couvertes par `period`, ou null. */
export function periodRange(period) {
  if (!period) return null;
  const [from, to] = period.split('-');
  const a = DECADES.findIndex((d) => d.from === from);
  const b = DECADES.findIndex((d) => d.to === to);
  return a >= 0 && b >= a ? [a, b] : null;
}

const periodOf = (a, b) => `${DECADES[a].from}-${DECADES[b].to}`;

/**
 * Nouvelle plage après un toucher sur la décennie `i` : hors plage, on l'étend jusqu'à elle ;
 * sur une extrémité, on la retire ; à l'intérieur, on ne garde qu'elle.
 */
export function togglePeriod(period, i) {
  const r = periodRange(period);
  if (!r) return periodOf(i, i);
  const [a, b] = r;
  if (i < a || i > b) return periodOf(Math.min(a, i), Math.max(b, i));
  if (a === b) return '';
  if (i === a) return periodOf(a + 1, b);
  if (i === b) return periodOf(a, b - 1);
  return periodOf(i, i);
}

/** « Années 80 », « 1950 – 1979 », « Avant 1980 », « Depuis 1990 ». */
export function periodLabel(period) {
  const r = periodRange(period);
  if (!r) return null;
  const [a, b] = r;
  if (a === b) return DECADES[a].label;
  const { from } = DECADES[a];
  const { to } = DECADES[b];
  if (!from) return `Avant ${Number(to) + 1}`;
  if (!to) return `Depuis ${from}`;
  return `${from} – ${to}`;
}

/**
 * Ce qu'on peut exclure de tous les tirages (réglage permanent, `filters.exclude`).
 * Les animés ne sont pas un genre TMDB : animation d'origine japonaise (cf. api/random.js).
 */
export const EXCLUDABLE = [{ key: 'anime', label: 'Animés', movie: 16, tv: 16 }, ...GENRES];

/** Thèmes de l'envie qui existent pour ce type (films ou séries). */
export const genresFor = (type, keys = []) => GENRES.filter((g) => g[type] && keys.includes(g.key));

/** Paramètres /api/random correspondant aux filtres. */
export function filterParams(type, filters) {
  const [fromYear = '', toYear = ''] = (filters.period ?? '').split('-');
  const exclude = filters.exclude ?? [];
  return {
    // L'envie du moment l'emporte : un thème coché n'est pas exclu en même temps.
    withoutGenres: [
      ...new Set(
        genresFor(type, exclude.filter((k) => k !== 'anime' && !(filters.genres ?? []).includes(k))).map((g) => g[type]),
      ),
    ].join('|'),
    noAnime: exclude.includes('anime') ? '1' : '',
    minRating: filters.minRating ?? '',
    maxRuntime: filters.maxRuntime ?? '',
    withGenres: [...new Set(genresFor(type, filters.genres).map((g) => g[type]))].join('|'),
    fromYear,
    toYear,
  };
}

/** Les trois tickets d'un tirage (paramètre `flavor` de /api/random). */
export const FLAVORS = [
  { key: 'classic', label: 'Un classique' },
  { key: 'niche', label: 'Une pépite' },
  { key: 'easy', label: 'Facile à regarder' },
];
