import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  api,
  itemKey,
  preloadImage,
  sleep,
  useLocalStorage,
  filterParams,
  genresFor,
  periodLabel,
  DEFAULT_PROVIDERS,
  FLAVORS,
  LIST_FLAVOR,
} from './lib.js';
import TypeToggle from './components/TypeToggle.jsx';
import Ticket from './components/Ticket.jsx';
import Settings from './components/Settings.jsx';
import Toast from './components/Toast.jsx';
import Onboarding from './components/Onboarding.jsx';
import Login from './components/Login.jsx';
import { authAvailable, currentUser } from './sync.js';
import { LIKED, DISLIKED, SEEN, isRated, tasteProfile, whyForYou, repelledBy, tasteFields } from './taste.js';

const TEAR_MS = 320; // durée de l'arrachage du ticket (cf. @keyframes tear)
const STAMP_MS = 520; // on laisse voir le tampon avant d'arracher
const STAMPS = { [LIKED]: 'Aimé', [SEEN]: 'Vu', [DISLIKED]: 'Bof' };
const MAX_SKIPS = 3; // « Autre » par proposition et par tirage ; « Déjà vu » ne compte pas
const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const shuffle = (a) => a.map((v) => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(([, v]) => v);
const localDay = () => new Date().toLocaleDateString('sv'); // AAAA-MM-JJ, à l'heure locale

/** Le tirage du jour pour ce type, prêt à afficher (`pos` ramené sur un ticket existant). */
function restoreDraw(daily, t) {
  const d = daily?.day === localDay() ? daily[t] : null;
  if (!d) return null;
  const slots = Object.fromEntries(
    Object.entries(d.slots).map(([k, s]) => [k, { ...s, pos: Math.min(s.pos, Math.max(0, s.list.length - 1)) }]),
  );
  return { ...d, slots };
}

export default function App() {
  const [type, setType] = useLocalStorage('emp.type', 'movie');
  const [providers, setProviders] = useLocalStorage('emp.providers', DEFAULT_PROVIDERS);
  const [filters, setFilters] = useLocalStorage('emp.filters', {
    minRating: '',
    maxRuntime: '',
    genres: [],
    period: '',
  });
  /**
   * {tmdb_id, type, titre, date_ajout, statut:'vu'|'aimé'|'pas aimé', poster?, genreIds?, cast?, directors?}[]
   * Tout ce qui est ici est écarté du tirage ; les titres notés (aimé / pas aimé) orientent aussi
   * les recommandations.
   */
  const [seen, setSeen] = useLocalStorage('emp.seen', []);
  /** Liste « à voir » : {tmdb_id, type, titre, poster, year, date_ajout}[] (importée ou ajoutée dans les réglages). */
  const [watchlist, setWatchlist] = useLocalStorage('emp.watchlist', []);
  const [onboarded, setOnboarded] = useLocalStorage('emp.onboarded', false);
  const [editingTaste, setEditingTaste] = useState(false);

  const rated = useMemo(() => seen.filter(isRated), [seen]);
  const profile = useMemo(() => (rated.length ? tasteProfile(rated, type) : null), [rated, type]);
  const tasteKey = profile
    ? `${profile.genres.join('|')}/${profile.avoidGenres.join('|')}/${profile.people.join('|')}`
    : '';
  // Un seul tirage par jour et par type : il est gardé (et resynchronisé) pour le retrouver après un rechargement.
  // { day, movie?: { slots, active, watching }, tv?: … }
  const [daily, setDaily] = useLocalStorage('emp.draw', null);
  const [initial] = useState(() => restoreDraw(daily, type));
  const todayDraw = restoreDraw(daily, type);
  // Réglages du tirage (plateformes, filtres, envie) : s'ils changent, on peut retirer le même jour.
  // La liste « à voir » n'y entre que si elle existe : les tirages faits avant elle restent valables.
  const listKeys = watchlist.map((w) => itemKey(w.type, w.tmdb_id)).sort();
  const settingsKey = JSON.stringify([[...providers].sort((a, b) => a - b), filters, ...(listKeys.length ? [listKeys] : [])]);
  // Les titres de ma liste passent en premier : le ticket « De ma liste » est le premier, et c'est lui qu'on montre.
  const flavors = watchlist.some((w) => w.type === type) ? [LIST_FLAVOR, ...FLAVORS] : FLAVORS;
  const stale = (d) => !!d && d.settings !== undefined && d.settings !== settingsKey;
  const drawStale = stale(todayDraw);

  const [rating, setRating] = useState(false); // le choix « aimé / sans plus / pas aimé » est ouvert
  const [watching, setWatching] = useState(initial?.watching ?? false); // « Je regarde » : le tirage est fini pour ce soir

  const [mode, setMode] = useState(initial ? 'result' : 'home'); // 'home' | 'result'
  // Un tirage = trois propositions (un classique, une pépite, un facile à regarder) ; on en montre une à la fois.
  // Chacune garde ses tickets passés avec « Autre » (`list`), pour pouvoir y revenir ; `pos` = ticket affiché
  // (`pos === list.length` pendant qu'on en tire un nouveau).
  const [slots, setSlots] = useState(initial?.slots ?? {}); // flavor → { list, pos, skips }
  const [active, setActive] = useState(initial?.active ?? FLAVORS[0].key);
  const slot = slots[active] ?? { list: [], pos: 0, skips: 0 };
  const ticket = slot.list[slot.pos] ?? null;
  const shown = (k) => slots[k]?.list[slots[k].pos] ?? null;
  const [loading, setLoading] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [stamped, setStamped] = useState(false);
  const [error, setError] = useState(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toast, setToast] = useState(null);
  // Appareil neuf : on propose de se connecter avant l'onboarding (pour retrouver son profil).
  const [skipLogin, setSkipLogin] = useState(false);

  const pools = useRef({}); // `${type}:${flavor}` → candidats d'une page TMDB aléatoire, déjà mélangés
  const skipped = useRef(new Set()); // "Autre" pendant la session
  const requestId = useRef(0);

  useEffect(() => {
    pools.current = {};
  }, [providers, filters, tasteKey, watchlist]);

  // Sauvegarde le tirage affiché dès qu'il change (pas pendant un tirage, où un ticket peut manquer).
  useEffect(() => {
    if (mode !== 'result' || loading || !Object.keys(slots).length) return;
    const day = localDay();
    setDaily((d) => {
      const prev = d?.day === day ? d : { day };
      // Le tirage garde les réglages avec lesquels il a été fait (pas ceux changés depuis).
      const settings = prev[type]?.settings ?? settingsKey;
      return { ...prev, [type]: { slots, active, watching, settings } };
    });
  }, [mode, loading, slots, active, watching, type, setDaily]);

  /** `taken` : titres déjà retenus pour les autres tickets du tirage (complété ici, pour éviter les doublons). */
  const nextCandidate = useCallback(
    async (t, flavor, seenKeys, taken) => {
      const poolKey = `${t}:${flavor}`;
      const fromList = flavor === LIST_FLAVOR.key;
      for (let refill = 0; refill < 6; refill++) {
        const pool = pools.current[poolKey] ?? [];
        while (pool.length) {
          const c = pool.pop();
          const k = itemKey(t, c.id);
          if (!seenKeys.has(k) && !skipped.current.has(k) && !taken.has(k)) {
            taken.add(k);
            return c;
          }
        }
        if (fromList) {
          if (refill > 0) throw new Error("Tu as fait le tour des titres de ta liste dispo sur tes plateformes.");
          pools.current[poolKey] = await availableFromList(t, seenKeys);
          continue;
        }
        const { results } = await api('/api/random', {
          type: t,
          flavor,
          providers: providers.join('|'),
          ...filterParams(t, filters),
          genres: profile?.genres.join('|') ?? '',
          people: t === 'movie' ? (profile?.people.join('|') ?? '') : '',
          avoidGenres: profile?.avoidGenres.join('|') ?? '',
        });
        if (!results.length) {
          const p = filterParams(t, filters);
          throw new Error(
            p.withGenres || p.fromYear || p.toYear
              ? 'Rien sur tes plateformes pour cette envie. Essaie un autre thème ou une autre époque.'
              : 'Aucun titre ne correspond à tes plateformes et à tes filtres. Élargis-les dans les réglages.',
          );
        }
        // Le serveur les renvoie du plus au moins probable : on pioche par la fin.
        pools.current[poolKey] = results.reverse();
      }
      throw new Error('Tous les titres tirés étaient déjà vus ou écartés. Tire à nouveau, ou élargis tes filtres.');
    },
    [providers, filters, profile, watchlist],
  );

  /** Titres « à voir » de ce type, pas encore vus et inclus dans un de mes abonnements, mélangés. */
  const availableFromList = async (t, seenKeys) => {
    const items = watchlist.filter((w) => w.type === t && !seenKeys.has(itemKey(t, w.tmdb_id)));
    const noun = t === 'movie' ? 'film' : 'série';
    if (!items.length) throw new Error(`Tu as déjà vu tous les titres (${noun}s) de ta liste à voir.`);
    const { results } = await api('/api/watchlist', {
      items: items.map((w) => itemKey(t, w.tmdb_id)).join('|'),
      providers: providers.join('|'),
    });
    const available = results.filter((r) => r.providers.length);
    if (!available.length) throw new Error(`Aucun(e) ${noun} de ta liste à voir n'est sur tes plateformes en ce moment.`);
    return shuffle(available);
  };

  /** Tire un ticket d'un profil donné, fiche complète et images préchargées. */
  const drawOne = useCallback(
    async (t, flavor, seenKeys, taken) => {
      // Un titre porté par une personne qu'on n'aime pas (réalisateur, tête d'affiche) est écarté
      // en silence ; au bout de 3 essais on le montre quand même plutôt que de boucler.
      let d;
      for (let attempt = 0; ; attempt++) {
        const c = await nextCandidate(t, flavor, seenKeys, taken);
        d = await api('/api/details', { type: t, id: c.id });
        // Un titre qu'on a mis soi-même dans sa liste n'est jamais écarté.
        if (attempt >= 2 || flavor === LIST_FLAVOR.key || !repelledBy(d, profile).length) break;
        skipped.current.add(itemKey(t, c.id));
      }
      await Promise.all([preloadImage(d.poster), preloadImage(d.backdrop)]);
      return d;
    },
    [nextCandidate, profile],
  );

  /**
   * Sans `only` : nouveau tirage des trois propositions. Avec `only` (un profil) : un ticket de plus pour
   * cette proposition, après « Autre » ; avec `replace`, le ticket affiché est retiré (« Déjà vu »).
   */
  const draw = useCallback(
    async (seenList = seen, only = null, replace = false) => {
      if (!providers.length) {
        setError('Choisis au moins une plateforme dans les réglages.');
        return;
      }
      const today = restoreDraw(daily, type);
      if (!only && today && !stale(today)) return; // déjà tiré aujourd'hui, avec ces réglages
      // Nouveau tirage complet : il prendra les réglages actuels.
      if (!only && today) setDaily((d) => ({ ...d, [type]: undefined }));
      const id = ++requestId.current;
      const t = type;
      const keys = only ? [only] : flavors.map((f) => f.key);
      setLoading(true);
      setError(null);

      // Le ticket affiché est arraché pendant qu'on cherche le suivant.
      let torn = Promise.resolve();
      if (ticket && keys.includes(active)) {
        setLeaving(true);
        torn = sleep(reduceMotion() ? 0 : TEAR_MS).then(() => {
          if (id !== requestId.current) return;
          setSlots((prev) => {
            if (!only) return {};
            const s = prev[only];
            const list = replace ? s.list.filter((_, i) => i !== s.pos) : s.list;
            return { ...prev, [only]: { ...s, list, pos: list.length } };
          });
          setLeaving(false);
        });
      }

      const seenKeys = new Set(seenList.map((s) => itemKey(s.type, s.tmdb_id)));
      const kept = only ? Object.values(slots).flatMap((s) => s.list) : [];
      const taken = new Set(kept.map((d) => itemKey(d.type, d.id)));
      const settled = await Promise.allSettled(keys.map((k) => drawOne(t, k, seenKeys, taken)));
      await torn;
      if (id !== requestId.current) return;

      const drawn = Object.fromEntries(keys.map((k, i) => [k, settled[i].value ?? null]));
      const failed = settled.find((s) => s.status === 'rejected');
      if (only) {
        const d = drawn[only];
        setSlots((prev) => {
          const s = prev[only];
          const list = d ? [...s.list, d] : s.list;
          return { ...prev, [only]: { list, pos: Math.max(0, list.length - 1), skips: s.skips + (d && !replace ? 1 : 0) } };
        });
        if (failed) setError(failed.reason.message);
      } else {
        // Un profil sans résultat (envie trop étroite) n'a simplement pas de ticket.
        setSlots(Object.fromEntries(keys.map((k) => [k, { list: drawn[k] ? [drawn[k]] : [], pos: 0, skips: 0 }])));
        const first = flavors.find((f) => drawn[f.key]);
        if (first) {
          setActive((a) => (drawn[LIST_FLAVOR.key] ? LIST_FLAVOR.key : drawn[a] ? a : first.key));
          setMode('result');
        } else if (failed) setError(failed.reason.message);
      }
      setLoading(false);
      setLeaving(false);
      setStamped(false);
      setWatching(false);
    },
    [seen, type, providers, ticket, slots, active, drawOne, daily, settingsKey, flavors],
  );

  const markSeen = async (statut) => {
    if (!ticket || loading) return;
    setRating(false);
    const entry = {
      tmdb_id: ticket.id,
      type: ticket.type,
      titre: ticket.title,
      date_ajout: new Date().toISOString(),
      statut,
      poster: ticket.poster,
      ...(statut === SEEN ? {} : tasteFields(ticket)),
    };
    const next = [entry, ...seen];
    setSeen(next);
    const verdict = { [LIKED]: 'aimé', [DISLIKED]: 'pas aimé', [SEEN]: 'vu' }[statut];
    setToast({ text: `${ticket.title} : noté « ${verdict} ».`, undo: entry });
    setStamped(STAMPS[statut]);
    setLoading(true);
    await sleep(reduceMotion() ? 0 : STAMP_MS);
    draw(next, active, true);
  };

  /** Change l'avis sur un titre déjà vu (réglages). Récupère ses genres et crédits s'il en manque. */
  const rate = async (entry, statut) => {
    let extra = {};
    if (statut !== SEEN && !entry.genreIds) {
      try {
        const { results } = await api('/api/taste', { items: `${entry.type}:${entry.tmdb_id}` });
        if (results[0]) extra = tasteFields(results[0]);
      } catch {
        // sans crédits, le titre reste noté : il comptera dès qu'on le renotera
      }
    }
    setSeen((list) => list.map((s) => (s === entry ? { ...s, ...extra, statut } : s)));
  };

  /** « Je regarde » : le titre rejoint les vus (sans avis : on le donnera après, dans les réglages). */
  const watch = () => {
    if (!ticket || loading) return;
    const entry = {
      tmdb_id: ticket.id,
      type: ticket.type,
      titre: ticket.title,
      date_ajout: new Date().toISOString(),
      statut: SEEN,
      poster: ticket.poster,
    };
    setSeen((list) => [entry, ...list]);
    setToast({ text: `${ticket.title} est ajouté à tes titres vus.`, undo: entry });
    setStamped('Ce soir');
    setWatching(true);
  };

  const skip = () => {
    if (!ticket || loading || slot.skips >= MAX_SKIPS) return;
    setRating(false);
    skipped.current.add(itemKey(ticket.type, ticket.id));
    draw(seen, active);
  };

  /** Revenir sur un ticket passé de la proposition affichée (ou repartir vers le dernier). */
  const browse = (step) => {
    setRating(false);
    setSlots((prev) => {
      const s = prev[active];
      return { ...prev, [active]: { ...s, pos: Math.min(Math.max(s.pos + step, 0), s.list.length - 1) } };
    });
  };

  const undoSeen = (entry) => {
    setSeen((list) => list.filter((s) => s !== entry));
    setToast(null);
    if (watching) {
      setWatching(false);
      setStamped(false);
    }
  };

  const goHome = () => {
    requestId.current++;
    setMode('home');
    setSlots({});
    setLoading(false);
    setLeaving(false);
    setStamped(false);
    setRating(false);
    setWatching(false);
    setError(null);
  };

  /** Réaffiche le tirage du jour (après « Terminé », un changement de type…). */
  const showDraw = (d) => {
    setSlots(d.slots);
    setActive(d.active);
    setWatching(d.watching);
    setMode('result');
  };

  const changeType = (t) => {
    if (t === type) return;
    setType(t);
    goHome();
    const d = restoreDraw(daily, t);
    if (d) showDraw(d);
  };

  const saveTaste = ({ rated: picked, providers: chosen }) => {
    const now = new Date().toISOString();
    const pickedKeys = new Set(picked.map((it) => itemKey(it.type, it.id)));
    const kept = new Map(rated.map((s) => [itemKey(s.type, s.tmdb_id), s]));
    const entries = picked.map((it) => ({
      tmdb_id: it.id,
      type: it.type,
      titre: it.title,
      date_ajout: kept.get(itemKey(it.type, it.id))?.date_ajout ?? now,
      statut: it.rating,
      poster: it.poster,
      genreIds: it.genreIds ?? [],
      cast: it.cast ?? [],
      directors: it.directors ?? [],
      ...(it.saga && { saga: it.saga, sagaName: it.sagaName }),
    }));
    // Un titre noté remplace son éventuelle entrée « vu » ; les titres notés décochés disparaissent.
    setSeen((list) => [
      ...entries,
      ...list.filter((s) => !isRated(s) && !pickedKeys.has(itemKey(s.type, s.tmdb_id))),
    ]);
    setProviders(chosen);
    setOnboarded(true);
    setEditingTaste(false);
    goHome();
  };

  if (!onboarded && !skipLogin && authAvailable() && !currentUser()) {
    return (
      <div className="app">
        <Login onSkip={() => setSkipLogin(true)} />
      </div>
    );
  }

  if (!onboarded || editingTaste) {
    return (
      <div className="app">
        <Onboarding
          initialRated={rated.map((s) => ({
            rating: s.statut,
            id: s.tmdb_id,
            type: s.type,
            title: s.titre,
            poster: s.poster,
            genreIds: s.genreIds,
            cast: s.cast,
            directors: s.directors,
            saga: s.saga,
            sagaName: s.sagaName,
          }))}
          initialProviders={onboarded ? providers : []}
          onDone={saveTaste}
          onCancel={onboarded ? () => setEditingTaste(false) : null}
        />
      </div>
    );
  }

  const noun = type === 'movie' ? 'un film' : 'une série';
  const seenCount = seen.filter((s) => s.type === type).length;
  const envie = [
    ...genresFor(type, filters.genres).map((g) => g.label),
    periodLabel(filters.period),
  ].filter(Boolean);
  const clearEnvie = () => setFilters((f) => ({ ...f, genres: [], period: '' }));

  return (
    <div className={`app app--${mode}`}>
      <header className="topbar">
        {mode === 'result' ? (
          <button className="wordmark" onClick={goHome}>
            Ce soir je regarde…
          </button>
        ) : (
          <span />
        )}
        <button className="settings-button" onClick={() => setSettingsOpen(true)}>
          Réglages
        </button>
      </header>

      <main className="main">
        {mode === 'home' && (
          <section className="hero">
            <h1 className="hero-title">Ce soir je regarde…</h1>
            <p className="hero-sub">
              {profile
                ? `Je tire ${noun} sur tes plateformes, dans l'esprit de ce que tu aimes. Jamais ce que tu as déjà vu.`
                : `Je tire ${noun} au hasard sur tes plateformes. Tu ne retombes jamais sur ce que tu as déjà vu.`}
            </p>
          </section>
        )}

        <TypeToggle value={type} onChange={changeType} />

        {mode === 'result' && !watching && (
          <div className="flavors" role="tablist" aria-label="Trois propositions">
            {flavors.map((f) => {
              const d = shown(f.key);
              const disabled = !d && f.key !== active;
              return (
                <button
                  key={f.key}
                  role="tab"
                  aria-selected={f.key === active}
                  className="flavor"
                  disabled={disabled || loading}
                  onClick={() => {
                    setRating(false);
                    setActive(f.key);
                  }}
                >
                  <span className="flavor-label">{f.label}</span>
                  <span className="flavor-title">{d ? d.title : f.key === active ? '…' : 'Rien trouvé'}</span>
                </button>
              );
            })}
          </div>
        )}

        {mode === 'result' && !watching && slot.list.length > 1 && (
          <div className="history-nav">
            <button
              className="link-button"
              onClick={() => browse(-1)}
              disabled={loading || slot.pos === 0}
              aria-label="Proposition précédente"
            >
              ‹ Précédente
            </button>
            <span>
              {Math.min(slot.pos + 1, slot.list.length)} / {slot.list.length}
            </span>
            <button
              className="link-button"
              onClick={() => browse(1)}
              disabled={loading || slot.pos >= slot.list.length - 1}
              aria-label="Proposition suivante"
            >
              Suivante ›
            </button>
          </div>
        )}

        <div className="dispenser">
          <div className="slot" aria-hidden />
          <div className="feed">
            {ticket && (
              <Ticket
                key={`${active}:${ticket.type}:${ticket.id}`}
                item={ticket}
                myProviders={providers}
                why={active === LIST_FLAVOR.key ? ['Dans ta liste à voir'] : whyForYou(ticket, profile)}
                leaving={leaving}
                stamped={stamped}
              />
            )}
            {loading && !ticket && <div className="paper-peek" role="status" aria-label="Tirage en cours" />}
            {!loading && !ticket && mode === 'home' && <div className="paper-tip" aria-hidden />}
          </div>
        </div>

        {mode === 'result' && drawStale && !loading && !settingsOpen && (
          <div className="error" role="status">
            <p>Tes réglages ont changé depuis ce tirage.</p>
            <button className="text-button" onClick={() => draw()}>
              Refaire le tirage
            </button>
          </div>
        )}

        {error && (
          <div className="error" role="alert">
            <p>{error}</p>
            {mode === 'result' && (
              <button className="text-button" onClick={() => draw(seen, active)}>
                Réessayer
              </button>
            )}
          </div>
        )}

        {mode === 'home' && (
          <div className="home-actions">
            {drawStale ? (
              <>
                <button className="draw-button" onClick={() => draw()} disabled={loading}>
                  {loading ? 'Tirage…' : 'Refaire le tirage'}
                </button>
                <p className="home-note">
                  Tes réglages ont changé depuis ton tirage du jour.{' '}
                  <button className="link-button" onClick={() => showDraw(todayDraw)}>
                    Revoir l'ancien
                  </button>
                </p>
              </>
            ) : todayDraw ? (
              <>
                <button className="draw-button" onClick={() => showDraw(todayDraw)}>
                  Revoir mon tirage
                </button>
                <p className="home-note">Tu as déjà tiré aujourd'hui. Nouveau tirage demain.</p>
              </>
            ) : (
              <button className="draw-button" onClick={() => draw()} disabled={loading}>
                {loading ? 'Tirage…' : `Tirer ${noun}`}
              </button>
            )}
            <p className="home-note">
              {seenCount > 0
                ? `${seenCount} ${type === 'movie' ? 'film' : 'série'}${seenCount > 1 ? 's' : ''} déjà vu${type === 'tv' ? 'e' : ''}${seenCount > 1 ? 's' : ''}, écarté${type === 'tv' ? 'e' : ''}${seenCount > 1 ? 's' : ''} du tirage.`
                : `${providers.length} plateforme${providers.length > 1 ? 's' : ''} dans le tirage. Change-les dans les réglages.`}
            </p>
            {envie.length > 0 ? (
              <p className="home-note envie-note">
                Envie : <strong>{envie.join(' · ')}</strong>{' '}
                <button className="link-button" onClick={clearEnvie}>
                  Effacer
                </button>
              </p>
            ) : (
              <button className="link-button home-note" onClick={() => setSettingsOpen('filters')}>
                Une envie particulière ? Genre, époque…
              </button>
            )}
          </div>
        )}
      </main>

      {mode === 'result' && ticket && (
        <nav
          className={rating ? 'action-bar is-rating' : watching ? 'action-bar is-watching' : 'action-bar'}
          aria-label="Que faire de ce titre"
        >
          {watching ? (
            <>
              <p className="watch-note">Bon film ! Tu pourras dire si tu as aimé dans Réglages, onglet Déjà vus.</p>
              <button className="btn btn-seen" onClick={goHome}>
                Terminé
              </button>
            </>
          ) : rating ? (
            <>
              <p className="rate-prompt">
                Tu l'as vu. Alors ?
                <button className="link-button" onClick={() => setRating(false)}>
                  Annuler
                </button>
              </p>
              <button className="btn btn-rate is-liked" onClick={() => markSeen(LIKED)} disabled={loading}>
                ♥ Aimé
              </button>
              <button className="btn btn-rate" onClick={() => markSeen(SEEN)} disabled={loading}>
                Sans plus
              </button>
              <button className="btn btn-rate is-disliked" onClick={() => markSeen(DISLIKED)} disabled={loading}>
                ✕ Pas aimé
              </button>
            </>
          ) : (
            <>
              <button className="btn btn-seen" onClick={() => setRating(true)} disabled={loading}>
                Déjà vu
              </button>
              <button
                className="btn btn-next"
                onClick={skip}
                disabled={loading || slot.skips >= MAX_SKIPS}
                title={slot.skips >= MAX_SKIPS ? 'Plus d\'autre tirage ici : reviens sur les précédentes' : undefined}
              >
                Autre <small>{MAX_SKIPS - slot.skips}</small>
              </button>
              <button className="btn btn-watch" onClick={watch} disabled={loading}>
                Je regarde
              </button>
            </>
          )}
        </nav>
      )}

      <footer className="credits">
        <p>
          Disponibilités fournies par{' '}
          <a href="https://www.justwatch.com/fr" target="_blank" rel="noreferrer">
            JustWatch
          </a>
          . Fiches et affiches de{' '}
          <a href="https://www.themoviedb.org" target="_blank" rel="noreferrer">
            TMDB
          </a>
          , notes complémentaires d'
          <a href="https://www.omdbapi.com" target="_blank" rel="noreferrer">
            OMDb
          </a>
          .
        </p>
        <p>Ce produit utilise l'API TMDB mais n'est ni approuvé ni certifié par TMDB.</p>
      </footer>

      <Settings
        open={!!settingsOpen}
        initialTab={typeof settingsOpen === 'string' ? settingsOpen : undefined}
        type={type}
        onClose={() => setSettingsOpen(false)}
        providers={providers}
        setProviders={setProviders}
        filters={filters}
        setFilters={setFilters}
        seen={seen}
        setSeen={setSeen}
        watchlist={watchlist}
        setWatchlist={setWatchlist}
        onRate={rate}
        onEditTaste={() => {
          setSettingsOpen(false);
          setEditingTaste(true);
        }}
      />

      {toast && (
        <Toast onDone={() => setToast(null)} action={toast.undo ? { label: 'Annuler', onClick: () => undoSeen(toast.undo) } : undefined}>
          {toast.text}
        </Toast>
      )}
    </div>
  );
}
