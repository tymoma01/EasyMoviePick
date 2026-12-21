import { useState } from 'react';
import { passwordAuth } from '../sync.js';
import { PASSWORD_RULES, passwordError, usernameError } from '../../lib/credentials.js';

/** Règles du mot de passe, cochées au fur et à mesure de la saisie. */
export function PasswordRules({ password }) {
  return (
    <ul className="password-rules" aria-label="Règles du mot de passe">
      {PASSWORD_RULES.map((r) => {
        const ok = r.test(password);
        return (
          <li key={r.label} className={ok ? 'is-ok' : undefined}>
            <span aria-hidden="true">{ok ? '✓' : '·'}</span> {r.label}
            <span className="visually-hidden">{ok ? ' : respecté' : ' : manquant'}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** Identifiant + mot de passe : se connecter, ou créer son compte. */
export function PasswordLogin() {
  const [mode, setMode] = useState('login'); // 'login' | 'signup'
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const signup = mode === 'signup';
  const switchMode = () => {
    setMode(signup ? 'login' : 'signup');
    setError(null);
    setConfirm('');
  };
  const submit = async (e) => {
    e.preventDefault();
    if (signup) {
      const problem =
        usernameError(username.trim().toLowerCase()) ??
        passwordError(password) ??
        (password !== confirm ? 'Les deux mots de passe ne sont pas identiques.' : null);
      if (problem) return setError(problem);
    }
    setBusy(true);
    setError(null);
    try {
      await passwordAuth(mode, username.trim(), password);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <form className="password-form" onSubmit={submit}>
      <input
        required
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        placeholder="Identifiant"
        aria-label="Identifiant"
        value={username}
        onChange={(e) => setUsername(e.target.value)}
      />
      <input
        type="password"
        required
        autoComplete={signup ? 'new-password' : 'current-password'}
        placeholder="Mot de passe"
        aria-label="Mot de passe"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      {signup && <PasswordRules password={password} />}
      {signup && (
        <input
          type="password"
          required
          autoComplete="new-password"
          placeholder="Confirme le mot de passe"
          aria-label="Confirmation du mot de passe"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
      )}
      {error && (
        <p className="password-error" role="alert">
          {error}
        </p>
      )}
      <button className="btn btn-next" disabled={busy}>
        {busy ? 'Un instant…' : signup ? 'Créer mon compte' : 'Se connecter'}
      </button>
      <p className="muted small">
        {signup ? 'Déjà un compte ? ' : 'Pas encore de compte ? '}
        <button type="button" className="link-button" onClick={switchMode}>
          {signup ? 'Se connecter' : 'Créer un compte'}
        </button>
      </p>
    </form>
  );
}

/** Premier écran sur un appareil neuf : se connecter (ou créer son compte) pour retrouver son profil, ou essayer sans compte. */
export default function Login({ onSkip }) {
  return (
    <div className="onboarding login">
      <section className="onboarding-body login-body">
        <h1 className="onboarding-title">Ce soir je regarde…</h1>
        <p className="onboarding-sub">
          Un film ou une série tiré au sort sur tes plateformes, selon tes goûts. Connecte-toi ou crée ton compte
          pour retrouver tes goûts, tes plateformes et tes déjà vus sur tous tes appareils.
        </p>
        <PasswordLogin />
        <button className="link-button" onClick={onSkip}>
          Continuer sans compte
        </button>
        <p className="muted small">Sans compte, tout reste sur cet appareil. Tu pourras te connecter plus tard dans les réglages.</p>
      </section>
    </div>
  );
}
