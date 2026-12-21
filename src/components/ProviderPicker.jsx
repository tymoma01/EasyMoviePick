import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib.js';

let providersCache = null;

/** Grille de plateformes FR à cocher (réglages et onboarding). */
const COMPACT_COUNT = 12;

/** `compact` : n'affiche d'abord que les plus courantes, le reste derrière « Voir les autres ». */
export default function ProviderPicker({ selected, setSelected, intro = true, compact = false }) {
  const [all, setAll] = useState(providersCache);
  const [showAll, setShowAll] = useState(!compact);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');

  const load = () => {
    setError(null);
    api('/api/providers')
      .then(({ results }) => setAll((providersCache = results)))
      .catch((e) => setError(e.message));
  };
  useEffect(() => {
    if (!providersCache) load();
  }, []);

  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const visible = useMemo(() => {
    if (!all) return [];
    const q = query.trim().toLowerCase();
    const list = q ? all.filter((p) => p.name.toLowerCase().includes(q)) : all;
    // Les plateformes cochées en tête, puis l'ordre de popularité TMDB.
    return [...list].sort((a, b) => selected.includes(b.id) - selected.includes(a.id));
  }, [all, query]); // volontairement sans `selected` : la tuile ne saute pas quand on la coche

  if (error) {
    return (
      <div className="error" role="alert">
        <p>Impossible de charger les plateformes. {error}</p>
        <button className="pill" onClick={load}>
          Réessayer
        </button>
      </div>
    );
  }
  if (!all) return <p className="muted">Chargement des plateformes…</p>;

  const shown = showAll || query.trim() ? visible : visible.slice(0, Math.max(COMPACT_COUNT, selected.length));

  return (
    <>
      {intro && (
        <p className="muted small">Coche les services auxquels tu es abonné. Le tirage ne pioche que là-dedans.</p>
      )}
      <input
        className="search"
        type="search"
        placeholder="Rechercher (Canal+, Arte…)"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="provider-grid">
        {shown.map((p) => {
          const on = selected.includes(p.id);
          return (
            <button
              key={p.id}
              className={on ? 'provider-tile is-on' : 'provider-tile'}
              aria-pressed={on}
              onClick={() => toggle(p.id)}
            >
              {p.logo ? <img src={p.logo} alt="" loading="lazy" /> : <span className="provider-tile-fallback" />}
              <span className="provider-tile-name">{p.name}</span>
              <span className="provider-tile-check" aria-hidden>
                ✓
              </span>
            </button>
          );
        })}
      </div>
      {shown.length < visible.length && (
        <button className="text-button" onClick={() => setShowAll(true)}>
          Voir les {visible.length - shown.length} autres plateformes
        </button>
      )}
    </>
  );
}
