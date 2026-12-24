import { useEffect, useRef, useState } from 'react';
import ProviderPicker from './ProviderPicker.jsx';
import WatchlistTab, { ImportBox } from './WatchlistTab.jsx';
import { GENRES, EXCLUDABLE, DECADES, periodRange, togglePeriod, periodLabel } from '../lib.js';
import { LIKED, DISLIKED, SEEN, isRated } from '../taste.js';
import { authAvailable, currentUser, logout, changePassword, lastSyncError } from '../sync.js';
import { PasswordLogin, PasswordRules } from './Login.jsx';
import { passwordError } from '../../lib/credentials.js';

const RATINGS = [
  [LIKED, '♥', 'Aimé'],
  [SEEN, 'Vu', 'Vu, sans avis'],
  [DISLIKED, '✕', 'Pas aimé'],
];

const TABS = [
  { id: 'providers', label: 'Plateformes' },
  { id: 'filters', label: 'Filtres' },
  { id: 'watchlist', label: 'À voir' },
  { id: 'seen', label: 'Déjà vus' },
  ...(authAvailable() ? [{ id: 'account', label: 'Compte' }] : []),
];
const RATING_OPTIONS = [
  ['', 'Peu importe'],
  ['6', '6+'],
  ['7', '7+'],
  ['8', '8+'],
];
const RUNTIME_OPTIONS = [
  ['', 'Peu importe'],
  ['90', '1 h 30'],
  ['120', '2 h'],
  ['150', '2 h 30'],
];

export default function Settings({ open, initialTab, type, onClose, providers, setProviders, filters, setFilters, seen, setSeen, watchlist, setWatchlist, onRate, onEditTaste }) {
  const dialog = useRef(null);
  const [tab, setTab] = useState('providers');

  useEffect(() => {
    const d = dialog.current;
    if (open && !d.open) {
      if (initialTab) setTab(initialTab);
      d.showModal();
    }
    if (!open && d.open) d.close();
  }, [open, initialTab]);

  return (
    <dialog
      ref={dialog}
      className="sheet"
      onClose={onClose}
      onClick={(e) => e.target === dialog.current && onClose()}
    >
      <div className="sheet-inner">
        <header className="sheet-head">
          <h2>Réglages</h2>
          <button className="icon-button" onClick={onClose} aria-label="Fermer">
            ✕
          </button>
        </header>

        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              className="tab"
              onClick={() => setTab(t.id)}
            >
              {t.label}
              {t.id === 'providers' && <span className="tab-badge">{providers.length}</span>}
              {t.id === 'watchlist' && watchlist.length > 0 && <span className="tab-badge">{watchlist.length}</span>}
              {t.id === 'seen' && seen.length > 0 && <span className="tab-badge">{seen.length}</span>}
            </button>
          ))}
        </div>

        <div className="sheet-body">
          {tab === 'providers' && open && <ProviderPicker selected={providers} setSelected={setProviders} />}
          {tab === 'filters' && <FiltersTab type={type} filters={filters} setFilters={setFilters} />}
          {tab === 'watchlist' && open && (
            <WatchlistTab watchlist={watchlist} setWatchlist={setWatchlist} providers={providers} seen={seen} setSeen={setSeen} />
          )}
          {tab === 'seen' && <SeenTab seen={seen} setSeen={setSeen} watchlist={watchlist} setWatchlist={setWatchlist} onRate={onRate} onEditTaste={onEditTaste} />}
          {tab === 'account' && <AccountTab />}
        </div>
      </div>
    </dialog>
  );
}

function FiltersTab({ type, filters, setFilters }) {
  const set = (k) => (v) => setFilters((f) => ({ ...f, [k]: v }));
  const selected = filters.genres ?? [];
  const toggleGenre = (key) =>
    set('genres')(selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]);
  const excluded = filters.exclude ?? [];
  const toggleExcluded = (key) =>
    set('exclude')(excluded.includes(key) ? excluded.filter((k) => k !== key) : [...excluded, key]);
  return (
    <>
      <fieldset className="filter-group">
        <legend>
          Thème <span className="muted small">· au moins un des thèmes cochés</span>
        </legend>
        <div className="pill-row">
          {GENRES.filter((g) => g[type]).map((g) => {
            const on = selected.includes(g.key);
            return (
              <button key={g.key} className={on ? 'pill is-on' : 'pill'} aria-pressed={on} onClick={() => toggleGenre(g.key)}>
                {g.label}
              </button>
            );
          })}
        </div>
      </fieldset>
      <fieldset className="filter-group">
        <legend>
          Toujours exclure <span className="muted small">· jamais proposé, sauf si coché dans Thème</span>
        </legend>
        <div className="pill-row">
          {EXCLUDABLE.filter((g) => g[type]).map((g) => {
            const on = excluded.includes(g.key);
            return (
              <button key={g.key} className={on ? 'pill is-on' : 'pill'} aria-pressed={on} onClick={() => toggleExcluded(g.key)}>
                {g.label}
              </button>
            );
          })}
        </div>
      </fieldset>
      <PeriodGroup value={filters.period ?? ''} onChange={set('period')} />
      <FilterGroup label="Note TMDB minimum" options={RATING_OPTIONS} value={filters.minRating} onChange={set('minRating')} />
      <FilterGroup
        label="Durée maximum"
        hint="Films uniquement"
        options={RUNTIME_OPTIONS}
        value={filters.maxRuntime}
        onChange={set('maxRuntime')}
      />
    </>
  );
}

function PeriodGroup({ value, onChange }) {
  const range = periodRange(value);
  const inRange = (i) => range && i >= range[0] && i <= range[1];
  return (
    <fieldset className="filter-group">
      <legend>
        Époque de sortie{' '}
        <span className="muted small">
          · {range ? periodLabel(value) : 'touche deux décennies pour prendre tout ce qui est entre'}
        </span>
      </legend>
      <div className="pill-row">
        <button className={range ? 'pill' : 'pill is-on'} aria-pressed={!range} onClick={() => onChange('')}>
          Peu importe
        </button>
        {DECADES.map((d, i) => (
          <button
            key={d.label}
            className={inRange(i) ? 'pill is-on' : 'pill'}
            aria-pressed={!!inRange(i)}
            onClick={() => onChange(togglePeriod(value, i))}
          >
            {d.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function FilterGroup({ label, hint, options, value, onChange }) {
  return (
    <fieldset className="filter-group">
      <legend>
        {label} {hint && <span className="muted small">· {hint}</span>}
      </legend>
      <div className="pill-row">
        {options.map(([v, l]) => (
          <button key={v} className={value === v ? 'pill is-on' : 'pill'} onClick={() => onChange(v)}>
            {l}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function SeenTab({ seen, setSeen, watchlist, setWatchlist, onRate, onEditTaste }) {
  const ratedCount = seen.filter(isRated).length;
  const seenKeys = new Set(seen.map((s) => `${s.type}:${s.tmdb_id}`));
  const inList = new Set(watchlist.map((w) => `${w.type}:${w.tmdb_id}`));
  return (
    <>
      <div className="taste-box">
        <p className="muted small">
          {ratedCount
            ? `${ratedCount} titre${ratedCount > 1 ? 's' : ''} noté${ratedCount > 1 ? 's' : ''} : ils orientent les propositions (genres, acteurs, réalisateurs). Change un avis avec ♥ / Vu / ✕.`
            : 'Indique ce que tu as aimé ou pas pour des propositions plus proches de tes goûts.'}
        </p>
        <button className="pill is-on" onClick={onEditTaste}>
          Modifier mes goûts
        </button>
      </div>
      <ImportBox toSeen inList={inList} seenKeys={seenKeys} setWatchlist={setWatchlist} setSeen={setSeen} />
      {seen.length ? <SeenList seen={seen} setSeen={setSeen} onRate={onRate} /> : (
        <p className="muted">Rien pour l'instant. Appuie sur « Déjà vu » quand un titre te dit quelque chose.</p>
      )}
    </>
  );
}

function SeenList({ seen, setSeen, onRate }) {
  return (
    <ul className="seen-list">
      {seen.map((s) => (
        <li key={`${s.type}:${s.tmdb_id}:${s.date_ajout}`} className="seen-item">
          {s.poster ? <img src={s.poster} alt="" loading="lazy" /> : <span className="seen-thumb" />}
          <div className="seen-text">
            <span className="seen-title">{s.titre}</span>
            <span className="muted small">
              {s.type === 'movie' ? 'Film' : 'Série'} · {new Date(s.date_ajout).toLocaleDateString('fr-FR')}
            </span>
          </div>
          <div className="rate-switch" role="radiogroup" aria-label={`Avis sur ${s.titre}`}>
            {RATINGS.map(([value, icon, label]) => (
              <button
                key={value}
                role="radio"
                aria-checked={s.statut === value}
                aria-label={label}
                title={label}
                className={`rate-switch-option is-${value === LIKED ? 'liked' : value === DISLIKED ? 'disliked' : 'seen'}`}
                onClick={() => s.statut !== value && onRate(s, value)}
              >
                {icon}
              </button>
            ))}
          </div>
          <button className="link-button" onClick={() => setSeen((list) => list.filter((x) => x !== s))}>
            Retirer
          </button>
        </li>
      ))}
    </ul>
  );
}

function AccountTab() {
  const user = currentUser();
  const [leaving, setLeaving] = useState(false);
  const [logoutError, setLogoutError] = useState(null); // Error (avec `unsaved` si des changements seraient perdus)
  const syncError = lastSyncError();
  const leave = async (force = false) => {
    setLeaving(true);
    setLogoutError(null);
    try {
      await logout({ force });
    } catch (e) {
      setLogoutError(e);
      setLeaving(false);
    }
  };
  if (!user) {
    return (
      <fieldset className="filter-group">
        <legend>Pas connecté</legend>
        {syncError && (
          <p className="password-error" role="alert">
            {syncError}
          </p>
        )}
        <p className="muted small">
          Connecte-toi pour sauvegarder tes goûts, plateformes, filtres et déjà vus, et les retrouver sur tous tes
          appareils. Ce que tu as déjà fait ici est repris dans un compte neuf.
        </p>
        <PasswordLogin />
      </fieldset>
    );
  }
  return (
    <>
      <fieldset className="filter-group">
        <legend>Connecté</legend>
        <p>
          Identifiant : <b>{user.name}</b>
        </p>
        {syncError ? (
          <p className="password-error" role="alert">
            {syncError}
          </p>
        ) : (
          <p className="muted small">Tes données sont sauvegardées en ligne et synchronisées sur tes appareils.</p>
        )}
        {logoutError && (
          <p className="password-error" role="alert">
            {logoutError.message}
          </p>
        )}
        <div className="pill-row">
          <button className="pill" disabled={leaving} onClick={() => leave()}>
            {leaving ? 'Déconnexion…' : 'Se déconnecter'}
          </button>
          {logoutError?.unsaved && (
            <button className="pill" disabled={leaving} onClick={() => leave(true)}>
              Se déconnecter quand même
            </button>
          )}
        </div>
        <p className="muted small">Se déconnecter efface les données de cet appareil ; elles restent sur ton compte.</p>
      </fieldset>
      <fieldset className="filter-group">
        <legend>Mot de passe</legend>
        <PasswordChange />
      </fieldset>
    </>
  );
}

function PasswordChange() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null); // { ok, text }
  if (!open) {
    return (
      <>
        {message?.ok && <p className="muted small" role="status">{message.text}</p>}
        <button className="pill" onClick={() => setOpen(true)}>
          Changer de mot de passe
        </button>
      </>
    );
  }
  const submit = async (e) => {
    e.preventDefault();
    const problem =
      passwordError(next) ?? (next !== confirm ? 'Les deux nouveaux mots de passe ne sont pas identiques.' : null);
    if (problem) return setMessage({ ok: false, text: problem });
    setBusy(true);
    setMessage(null);
    try {
      await changePassword(current, next);
      setCurrent('');
      setNext('');
      setConfirm('');
      setOpen(false);
      setMessage({ ok: true, text: 'Mot de passe changé.' });
    } catch (err) {
      setMessage({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="password-form" onSubmit={submit}>
      <input
        type="password"
        required
        autoComplete="current-password"
        placeholder="Mot de passe actuel"
        aria-label="Mot de passe actuel"
        value={current}
        onChange={(e) => setCurrent(e.target.value)}
      />
      <input
        type="password"
        required
        autoComplete="new-password"
        placeholder="Nouveau mot de passe"
        aria-label="Nouveau mot de passe"
        value={next}
        onChange={(e) => setNext(e.target.value)}
      />
      <PasswordRules password={next} />
      <input
        type="password"
        required
        autoComplete="new-password"
        placeholder="Confirme le nouveau mot de passe"
        aria-label="Confirmation du nouveau mot de passe"
        value={confirm}
        onChange={(e) => setConfirm(e.target.value)}
      />
      {message && !message.ok && (
        <p className="password-error" role="alert">
          {message.text}
        </p>
      )}
      <div className="pill-row">
        <button className="pill is-on" disabled={busy}>
          {busy ? 'Un instant…' : 'Enregistrer'}
        </button>
        <button
          type="button"
          className="pill"
          onClick={() => {
            setOpen(false);
            setMessage(null);
          }}
        >
          Annuler
        </button>
      </div>
    </form>
  );
}
