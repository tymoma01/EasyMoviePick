import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api, itemKey } from '../lib.js';
import TypeToggle from './TypeToggle.jsx';
import ProviderPicker from './ProviderPicker.jsx';
import { LIKED, DISLIKED } from '../taste.js';

const SUGGESTED_MIN = 3;
const TASTE_BATCH = 60;

/**
 * Premier passage (ou « Modifier mes goûts ») : 1. les titres aimés ou pas, 2. les plateformes.
 * `onDone({ rated, providers })` reçoit les titres notés ({…, rating: 'aimé'|'pas aimé'})
 * enrichis de leurs genres, acteurs et réalisateurs.
 */
export default function Onboarding({ initialRated, initialProviders, onDone, onCancel }) {
  const [step, setStep] = useState(1);
  const [rated, setRated] = useState(() => new Map(initialRated.map((it) => [itemKey(it.type, it.id), it])));
  const [mode, setMode] = useState(LIKED); // ce que fait un toucher sur une affiche
  const [providers, setProviders] = useState(initialProviders);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  // Toucher une affiche lui donne l'avis du mode courant ; la retoucher avec le même avis l'enlève.
  // Une saga note tous ses films d'un coup.
  const toggle = (it, rating = mode) =>
    setRated((m) => {
      const next = new Map(m);
      const films = it.kind === 'saga' ? it.parts.map((p) => ({ ...p, saga: it.id, sagaName: it.title })) : [it];
      const off = films.every((f) => next.get(itemKey(f.type, f.id))?.rating === rating);
      for (const f of films) {
        const k = itemKey(f.type, f.id);
        if (off) next.delete(k);
        else next.set(k, { ...(next.get(k) ?? f), rating });
      }
      return next;
    });
  const remove = (it) =>
    setRated((m) => {
      const next = new Map(m);
      for (const [k, v] of next) if (it.saga ? v.saga === it.saga : k === itemKey(it.type, it.id)) next.delete(k);
      return next;
    });
  const likedCount = [...rated.values()].filter((it) => it.rating === LIKED).length;
  const dislikedCount = rated.size - likedCount;

  const finish = async () => {
    setSaving(true);
    setError(null);
    try {
      const items = [...rated.values()];
      const missing = items.filter((it) => !it.genreIds);
      const taste = new Map();
      // /api/taste prend 60 titres au plus : quelques sagas suffisent à dépasser.
      const batches = [];
      for (let i = 0; i < missing.length; i += TASTE_BATCH) batches.push(missing.slice(i, i + TASTE_BATCH));
      const answers = await Promise.all(
        batches.map((b) => api('/api/taste', { items: b.map((it) => `${it.type}:${it.id}`).join('|') })),
      );
      for (const { results } of answers) for (const t of results) taste.set(itemKey(t.type, t.id), t);
      onDone({
        rated: items.map((it) => ({ ...it, ...taste.get(itemKey(it.type, it.id)) })),
        providers,
      });
    } catch (e) {
      setError(`Impossible d'analyser les titres choisis (genres, acteurs). ${e.message}`);
      setSaving(false);
    }
  };

  return (
    <div className="onboarding">
      <header className="onboarding-head">
        <span className="onboarding-step">Étape {step} sur 2</span>
        {onCancel && (
          <button className="link-button" onClick={onCancel}>
            Annuler
          </button>
        )}
      </header>

      {step === 1 ? (
        <RateStep rated={rated} toggle={toggle} remove={remove} mode={mode} setMode={setMode} />
      ) : (
        <section className="onboarding-body">
          <h1 className="onboarding-title">Tu regardes sur quoi ?</h1>
          <p className="onboarding-sub">Coche tes abonnements. On ne te proposera que ce qui y est disponible.</p>
          <ProviderPicker selected={providers} setSelected={setProviders} intro={false} compact />
        </section>
      )}

      {error && (
        <div className="error onboarding-error" role="alert">
          <p>{error}</p>
        </div>
      )}

      <nav className="onboarding-bar">
        {step === 1 ? (
          <>
            <span className="onboarding-count">
              {rated.size === 0
                ? `Choisis-en au moins ${SUGGESTED_MIN}`
                : [
                    likedCount && `${likedCount} aimé${likedCount > 1 ? 's' : ''}`,
                    dislikedCount && `${dislikedCount} pas aimé${dislikedCount > 1 ? 's' : ''}`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
            </span>
            <button className="btn btn-other" onClick={() => setStep(2)}>
              {rated.size ? 'Continuer' : 'Passer'}
            </button>
          </>
        ) : (
          <>
            <button className="btn btn-seen btn-back" onClick={() => setStep(1)} disabled={saving}>
              Retour
            </button>
            <button className="btn btn-other" onClick={finish} disabled={!providers.length || saving}>
              {saving ? 'Un instant…' : providers.length ? "C'est parti" : 'Choisis une plateforme'}
            </button>
          </>
        )}
      </nav>
    </div>
  );
}

const EMPTY_FEED = { items: [], page: 0, hasMore: true, loading: false, error: null };
const SKELETONS_FIRST = 16;
const SKELETONS_MORE = 8;

function RateStep({ rated, toggle, remove, mode, setMode }) {
  const [type, setType] = useState('movie');
  const [query, setQuery] = useState('');
  const [feeds, setFeeds] = useState({ movie: EMPTY_FEED, tv: EMPTY_FEED });
  const [results, setResults] = useState(null); // null = pas de recherche en cours
  const [searchError, setSearchError] = useState(null);
  const feedsRef = useRef(feeds);
  feedsRef.current = feeds;
  const sentinel = useRef(null);

  const patchFeed = (t, patch) => setFeeds((f) => ({ ...f, [t]: { ...f[t], ...(typeof patch === 'function' ? patch(f[t]) : patch) } }));

  const loadMore = useCallback(async (t) => {
    const f = feedsRef.current[t];
    if (f.loading || !f.hasMore) return;
    feedsRef.current = { ...feedsRef.current, [t]: { ...f, loading: true } }; // verrou immédiat
    patchFeed(t, { loading: true, error: null });
    try {
      const data = await api('/api/suggestions', { type: t, page: f.page + 1 });
      patchFeed(t, (cur) => ({
        items: mergeFeed(cur.items, data.results),
        page: data.page,
        hasMore: data.hasMore,
        loading: false,
      }));
    } catch (e) {
      patchFeed(t, { loading: false, error: e.message });
    }
  }, []);

  const feed = feeds[type];
  const browsing = results === null;

  // Défilement infini : on charge la suite quand le bas de la grille arrive à ~2 écrans.
  // L'observateur est recréé après chaque chargement : si le bas est encore visible
  // (grand écran), il se redéclenche tout seul jusqu'à remplir la page.
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !browsing || feed.error || !feed.hasMore) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && loadMore(type), { rootMargin: '0px 0px 200% 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [type, browsing, feed.page, feed.error, feed.hasMore, loadMore]);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults(null);
      setSearchError(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const data = await api('/api/search', { q });
        if (!cancelled) {
          setResults(data.results);
          setSearchError(null);
        }
      } catch (e) {
        if (!cancelled) setSearchError(e.message);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query]);

  const picked = useMemo(() => chipsOf(rated.values()), [rated]);
  const list = browsing ? feed.items : results;
  const skeletons = browsing && feed.loading ? (feed.items.length ? SKELETONS_MORE : SKELETONS_FIRST) : 0;

  return (
    <section className="onboarding-body">
      <h1 className="onboarding-title">Qu'est-ce que tu as aimé ?</h1>
      <p className="onboarding-sub">
        Touche les films et séries que tu as vus. On ne te les proposera plus, et on s'en sert pour viser juste :
        plus de titres comme ceux que tu as aimés, moins comme les autres.
      </p>

      {picked.length > 0 && (
        <ul className="picked-strip" aria-label="Titres choisis">
          {picked.map((it) => (
            <li key={it.key}>
              <button
                className={it.rating === DISLIKED ? 'picked-chip is-disliked' : 'picked-chip'}
                onClick={() => remove(it)}
                aria-label={`Retirer ${it.title} (${it.rating})`}
              >
                {it.rating === DISLIKED ? '✕' : '♥'} {it.title}
                {it.count > 1 && ` (${it.count})`}
                <span aria-hidden>✕</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="rate-toolbar">
        <input
          className="search"
          type="search"
          placeholder="Rechercher un film ou une série…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <div className="rate-toolbar-row">
          {browsing ? <TypeToggle value={type} onChange={setType} /> : <span className="muted small">Résultats de recherche</span>}
          <div className="rate-mode" role="radiogroup" aria-label="Ce que fait un toucher sur une affiche">
            <button role="radio" aria-checked={mode === LIKED} className="pill rate-pill is-liked" onClick={() => setMode(LIKED)}>
              ♥ Aimé
            </button>
            <button
              role="radio"
              aria-checked={mode === DISLIKED}
              className="pill rate-pill is-disliked"
              onClick={() => setMode(DISLIKED)}
            >
              ✕ Pas aimé
            </button>
          </div>
        </div>
      </div>

      {searchError && <p className="muted small">La recherche n'a pas abouti. {searchError}</p>}
      {results?.length === 0 && <p className="muted">Aucun résultat pour « {query.trim()} ».</p>}

      <div className="poster-grid" aria-busy={skeletons > 0}>
        {list.map((it) => {
          const r = tileRating(it, rated);
          const saga = it.kind === 'saga';
          const detail = saga
            ? `Saga, ${it.parts.length} films`
            : [!browsing && (it.type === 'movie' ? 'Film' : 'Série'), it.year].filter(Boolean).join(', ');
          const cls = r === LIKED ? ' is-on' : r === DISLIKED ? ' is-on is-disliked' : '';
          return (
            <button
              key={tileKey(it)}
              className={`poster-tile${saga ? ' is-saga' : ''}${cls}`}
              aria-label={`${it.title}, ${detail}${r ? ` : ${r}` : ''}`}
              aria-pressed={!!r}
              onClick={() => toggle(it)}
            >
              {it.poster ? (
                <>
                  <img src={it.poster} alt="" loading="lazy" decoding="async" />
                  <span className="poster-tile-caption" aria-hidden>
                    <span className="poster-tile-title">{it.title}</span>
                    {detail && <small>{detail}</small>}
                  </span>
                </>
              ) : (
                <span className="poster-tile-fallback">
                  {it.title}
                  {detail && <small>{detail}</small>}
                </span>
              )}
              <span className="poster-tile-check" aria-hidden>
                {r === DISLIKED ? '✕' : '♥'}
              </span>
            </button>
          );
        })}
        {Array.from({ length: skeletons }, (_, i) => (
          <span key={`sk${i}`} className="poster-tile is-skeleton" aria-hidden />
        ))}
      </div>

      {browsing && (
        <div ref={sentinel} className="feed-end">
          {feed.error ? (
            <>
              <p className="muted small">Le chargement s'est arrêté. {feed.error}</p>
              <button className="text-button" onClick={() => loadMore(type)}>
                Réessayer
              </button>
            </>
          ) : (
            !feed.hasMore && (
              <p className="muted small">
                Ce sont les {type === 'movie' ? 'films les plus connus' : 'séries les plus connues'}. Il en manque un ? Cherche-le en haut.
              </p>
            )
          )}
        </div>
      )}
    </section>
  );
}

const tileKey = (it) => (it.kind === 'saga' ? `saga:${it.id}` : itemKey(it.type, it.id));

/** Ajoute une page au fil : sans doublons, ni film déjà présent dans une saga affichée. */
function mergeFeed(items, page) {
  const keys = new Set();
  for (const it of [...items, ...page]) {
    if (it.kind === 'saga') for (const p of it.parts) keys.add(itemKey(p.type, p.id));
  }
  const out = [];
  const seen = new Set();
  for (const it of [...items, ...page]) {
    const k = tileKey(it);
    if (seen.has(k) || (it.kind !== 'saga' && keys.has(k))) continue;
    seen.add(k);
    out.push(it);
  }
  return out;
}

/** Avis porté par une tuile : celui de tous les films d'une saga s'ils sont d'accord. */
function tileRating(it, rated) {
  if (it.kind !== 'saga') return rated.get(itemKey(it.type, it.id))?.rating;
  const ratings = new Set(it.parts.map((p) => rated.get(itemKey(p.type, p.id))?.rating));
  return ratings.size === 1 ? [...ratings][0] : undefined;
}

/** Chips du haut : un par titre, ou un par saga (« Harry Potter, 8 films »). */
function chipsOf(rated) {
  const chips = new Map();
  for (const it of rated) {
    const k = it.saga ? `saga:${it.saga}` : itemKey(it.type, it.id);
    const c = chips.get(k);
    if (c) c.count++;
    else chips.set(k, { ...it, title: it.saga ? it.sagaName : it.title, count: 1, key: k });
  }
  return [...chips.values()];
}
