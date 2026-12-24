import { useEffect, useMemo, useState } from 'react';
import { api, itemKey } from '../lib.js';
import { SEEN } from '../taste.js';

const CHUNK = 150; // MAX_ITEMS de /api/watchlist
const IMPORT_CONCURRENCY = 4;

const entryOf = (r) => ({
  tmdb_id: r.id,
  type: r.type,
  titre: r.title,
  poster: r.poster,
  year: r.year,
  date_ajout: new Date().toISOString(),
});

/**
 * Une ligne de note → { title, year }. Retire puces, cases à cocher et numéros
 * (« - », « • », « ☐ », « 1. »…) ; une année entre parenthèses ou après un tiret aide à choisir.
 * Une coche (✅, ✔, ✓, ☑) marque un titre déjà vu.
 */
export function parseLine(line) {
  const seen = /[✅✔✓☑]/u.test(line);
  let s = line.replace(/[✅✔✓☑]\uFE0F?/gu, '').replace(/^[\s\-–—*•·◦▪☐☑✓✔︎□■>]+/u, '').replace(/^\d+[.)]\s+/, '').trim();
  let year = null;
  // « Dune (2021) » ou « Heat - 1995 », pas « Blade Runner 2049 ».
  const m = s.match(/\s*(?:\(\s*((?:19|20)\d{2})\s*\)|(?:\s*,|\s[–-])\s*((?:19|20)\d{2}))\s*$/);
  if (m) {
    year = m[1] ?? m[2];
    s = s.slice(0, m.index).trim();
  }
  return s.length >= 2 ? { title: s, year, seen } : null;
}

const norm = (s) =>
  (s ?? '')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '');

/**
 * Meilleur résultat TMDB pour une ligne. Les titres exacts (français ou original) d'abord, de la bonne
 * année si elle est donnée ; parmi eux, le plus connu (nombre de votes) : « Crash » donne le film
 * oscarisé plutôt que la série, « Oldboy » l'original plutôt que le remake.
 */
export function bestMatch(results, { title, year }) {
  const q = norm(title);
  const exact = results.filter((r) => norm(r.title) === q || norm(r.originalTitle) === q);
  for (const pool of [exact, results]) {
    const dated = year ? pool.filter((r) => r.year === year) : pool;
    const list = dated.length ? dated : pool;
    if (list.length) return list.reduce((a, b) => ((b.votes ?? 0) > (a.votes ?? 0) ? b : a));
  }
  return null;
}

async function resolve(line) {
  const { results } = await api('/api/search', { q: line.title });
  return bestMatch(results, line);
}

export default function WatchlistTab({ watchlist, setWatchlist, providers, seen, setSeen }) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState(null);
  const [searchError, setSearchError] = useState(null);
  const [availability, setAvailability] = useState(null); // key → [noms de plateformes] ; null = en cours
  const [availError, setAvailError] = useState(null);

  const inList = useMemo(() => new Set(watchlist.map((w) => itemKey(w.type, w.tmdb_id))), [watchlist]);
  const seenKeys = useMemo(() => new Set(seen.map((s) => itemKey(s.type, s.tmdb_id))), [seen]);
  // Le dernier ajout fait foi : un titre ajouté à la liste quitte les déjà vus.
  const add = (r) => {
    const k = itemKey(r.type, r.id);
    setWatchlist((list) => (inList.has(k) ? list : [entryOf(r), ...list]));
    if (seenKeys.has(k)) setSeen((list) => list.filter((s) => itemKey(s.type, s.tmdb_id) !== k));
  };
  const remove = (w) => setWatchlist((list) => list.filter((x) => x !== w));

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

  const listKey = [...inList].sort().join('|');
  useEffect(() => {
    if (!listKey) return setAvailability({});
    let cancelled = false;
    setAvailability(null);
    setAvailError(null);
    const keys = listKey.split('|');
    const chunks = Array.from({ length: Math.ceil(keys.length / CHUNK) }, (_, i) => keys.slice(i * CHUNK, (i + 1) * CHUNK));
    Promise.all(chunks.map((c) => api('/api/watchlist', { items: c.join('|'), providers: providers.join('|') })))
      .then((parts) => {
        if (cancelled) return;
        const map = {};
        for (const r of parts.flatMap((p) => p.results)) map[itemKey(r.type, r.id)] = r.providers.map((p) => p.name);
        setAvailability(map);
      })
      .catch((e) => !cancelled && (setAvailError(e.message), setAvailability({})));
    return () => {
      cancelled = true;
    };
  }, [listKey, providers]);

  const availableCount = availability
    ? watchlist.filter((w) => {
        const k = itemKey(w.type, w.tmdb_id);
        return !seenKeys.has(k) && availability[k]?.length;
      }).length
    : 0;

  return (
    <>
      <div className="taste-box">
        <p className="muted small">
          Les titres que tu veux voir. Quand l'un d'eux est sur tes plateformes, il t'est proposé dans le ticket « De ma
          liste » du tirage.
          {availability && watchlist.length > 0 && ` En ce moment : ${availableCount} dispo sur ${watchlist.length}.`}
        </p>
      </div>

      <input
        className="search"
        type="search"
        placeholder="Ajouter un film ou une série…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {searchError && <p className="muted small">La recherche n'a pas abouti. {searchError}</p>}
      {results?.length === 0 && <p className="muted">Aucun résultat pour « {query.trim()} ».</p>}
      {results?.length > 0 && (
        <ul className="seen-list">
          {results.slice(0, 8).map((r) => {
            const added = inList.has(itemKey(r.type, r.id));
            return (
              <li key={itemKey(r.type, r.id)} className="seen-item">
                {r.poster ? <img src={r.poster} alt="" loading="lazy" /> : <span className="seen-thumb" />}
                <div className="seen-text">
                  <span className="seen-title">{r.title}</span>
                  <span className="muted small">{[r.type === 'movie' ? 'Film' : 'Série', r.year].filter(Boolean).join(' · ')}</span>
                </div>
                <button className={added ? 'pill is-on' : 'pill'} disabled={added} onClick={() => add(r)}>
                  {added ? 'Ajouté' : 'Ajouter'}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <ImportBox inList={inList} seenKeys={seenKeys} setWatchlist={setWatchlist} setSeen={setSeen} />

      {availError && <p className="muted small">Impossible de vérifier les disponibilités. {availError}</p>}
      {watchlist.length ? (
        <ul className="seen-list">
          {watchlist.map((w) => {
            const k = itemKey(w.type, w.tmdb_id);
            const on = availability?.[k];
            const status = seenKeys.has(k)
              ? 'Déjà vu'
              : !availability
                ? 'Vérification…'
                : on?.length
                  ? `Dispo sur ${on.join(', ')}`
                  : 'Pas sur tes plateformes';
            return (
              <li key={k} className="seen-item">
                {w.poster ? <img src={w.poster} alt="" loading="lazy" /> : <span className="seen-thumb" />}
                <div className="seen-text">
                  <span className="seen-title">{w.titre}</span>
                  <span className={on?.length && !seenKeys.has(k) ? 'small watch-available' : 'muted small'}>
                    {[w.type === 'movie' ? 'Film' : 'Série', w.year, status].filter(Boolean).join(' · ')}
                  </span>
                </div>
                <button className="link-button" onClick={() => remove(w)}>
                  Retirer
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="muted">Ta liste est vide. Cherche un titre ci-dessus, ou colle ta liste.</p>
      )}
    </>
  );
}

/**
 * Coller une liste (note, message…) : une ligne par titre, chacune cherchée sur TMDB.
 * Par défaut vers la liste « à voir » (les titres cochés ✅ vont aux déjà vus) ; avec `toSeen`, tout va aux déjà vus.
 */
export function ImportBox({ toSeen = false, inList = new Set(), seenKeys, setWatchlist, setSeen }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState(null); // { added, already, missing: [] }

  const run = async () => {
    const lines = text.split(/\r?\n/).map(parseLine).filter(Boolean);
    if (!lines.length) return;
    setBusy(true);
    setReport(null);
    const found = new Array(lines.length);
    let next = 0;
    const worker = async () => {
      while (next < lines.length) {
        const i = next++;
        try {
          found[i] = await resolve(lines[i]);
        } catch {
          found[i] = null;
        }
      }
    };
    await Promise.all(Array.from({ length: IMPORT_CONCURRENCY }, worker));
    const missing = lines.filter((_, i) => !found[i]).map((l) => l.title);
    // Le dernier ajout fait foi (dans le texte collé comme avec ce qui existait) : un titre mis à voir
    // quitte les déjà vus, et inversement. Coller de nouveau une liste annule donc un import au mauvais endroit.
    const wanted = new Map(); // → liste « à voir »
    const watched = new Map(); // → déjà vus (tout, avec `toSeen` ; sinon les lignes cochées ✅)
    found.forEach((r, i) => {
      if (!r) return;
      const k = itemKey(r.type, r.id);
      const [to, from] = toSeen || lines[i].seen ? [watched, wanted] : [wanted, watched];
      from.delete(k);
      to.set(k, entryOf(r));
    });
    const newWanted = [...wanted].filter(([k]) => !inList.has(k)).map(([, e]) => e);
    const newWatched = [...watched].filter(([k]) => !seenKeys.has(k)).map(([, { year, ...e }]) => ({ ...e, statut: SEEN }));
    const leftSeen = [...wanted.keys()].filter((k) => seenKeys.has(k)).length;
    const leftList = [...watched.keys()].filter((k) => inList.has(k)).length;
    const keyOf = (x) => itemKey(x.type, x.tmdb_id);
    if (newWanted.length || leftList) {
      setWatchlist((list) => [...newWanted, ...list.filter((w) => !watched.has(keyOf(w)))]);
    }
    if (newWatched.length || leftSeen) {
      setSeen((list) => [...newWatched, ...list.filter((s) => !wanted.has(keyOf(s)))]);
    }
    const target = toSeen ? watched : wanted;
    setReport({
      added: newWanted.length,
      watched: newWatched.length,
      already: target.size - (toSeen ? newWatched.length : newWanted.length),
      leftSeen,
      leftList,
      missing,
    });
    setText(missing.join('\n')); // ce qui n'a pas été trouvé reste là, à corriger
    setBusy(false);
  };

  return (
    <details className="filter-group import-box">
      <summary>Importer une liste</summary>
      <p className="muted small">
        Colle ta liste (depuis Notes, par exemple) : un titre par ligne. Ajoute l'année pour lever un doute, ex. « Dune
        (2021) ».{toSeen ? ' Ils ne te seront plus proposés et quittent la liste à voir.' : ' Un titre coché ✅ va dans tes déjà vus ; les autres quittent les déjà vus s\'ils y étaient.'}{' '}
        Vérifie ensuite que c'est le bon titre qui a été retenu.
      </p>
      <textarea
        className="search import-text"
        rows={6}
        placeholder={'Le Parrain\nDune (2021)\nThe Bear'}
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {report && (
        <p className="small" role="status">
          {toSeen
            ? `${report.watched} ajouté${report.watched > 1 ? 's' : ''} aux déjà vus`
            : `${report.added} ajouté${report.added > 1 ? 's' : ''}`}
          {report.already > 0 && `, ${report.already} déjà ${toSeen ? 'dans tes vus' : 'dans la liste'}`}
          {!toSeen && report.watched > 0 && `, ${report.watched} coché${report.watched > 1 ? 's' : ''} ajouté${report.watched > 1 ? 's' : ''} aux déjà vus`}
          {report.leftSeen > 0 && `, ${report.leftSeen} retiré${report.leftSeen > 1 ? 's' : ''} des déjà vus`}
          {report.leftList > 0 && `, ${report.leftList} retiré${report.leftList > 1 ? 's' : ''} de la liste à voir`}
          {report.missing.length > 0 && `. Pas trouvé (laissé ci-dessus) : ${report.missing.join(', ')}`}.
        </p>
      )}
      <button className="pill is-on" disabled={busy || !text.trim()} onClick={run}>
        {busy ? 'Recherche…' : 'Importer'}
      </button>
    </details>
  );
}
