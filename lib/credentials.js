// Règles des identifiants et mots de passe, partagées par le serveur (api/account.js)
// et les formulaires (src/components/Login.jsx, Settings.jsx) : mêmes règles, mêmes messages.

export const PASSWORD_RULES = [
  { label: '8 caractères minimum', test: (p) => p.length >= 8 },
  { label: 'au moins une lettre', test: (p) => /\p{L}/u.test(p) },
  { label: 'au moins un chiffre', test: (p) => /\d/.test(p) },
];
export const MAX_PASSWORD = 200;

/** Message d'erreur pour un nouveau mot de passe, ou null s'il est valable. */
export function passwordError(p) {
  if (typeof p !== 'string' || !p) return 'Choisis un mot de passe.';
  if (p.length > MAX_PASSWORD) return `Mot de passe trop long (${MAX_PASSWORD} caractères maximum).`;
  const missing = PASSWORD_RULES.filter((r) => !r.test(p)).map((r) => r.label);
  if (!missing.length) return null;
  return `Mot de passe trop faible : il faut ${missing.join(', ').replace(/, ([^,]*)$/, ' et $1')}.`;
}

/** Message d'erreur pour un identifiant (déjà en minuscules), ou null s'il est valable. */
export function usernameError(u) {
  if (!u) return 'Choisis un identifiant.';
  if (u.length < 3) return `Identifiant trop court : 3 caractères minimum (${u.length} pour l'instant).`;
  if (u.length > 30) return `Identifiant trop long : 30 caractères maximum (${u.length} pour l'instant).`;
  const bad = [...new Set(u.match(/[^a-z0-9._-]/g) ?? [])];
  if (bad.length) {
    const shown = bad.map((c) => (c === ' ' ? 'les espaces' : `« ${c} »`)).join(', ');
    return `Identifiant : ${shown} ${bad.length > 1 ? 'ne sont pas autorisés' : "n'est pas autorisé"}. Utilise des lettres sans accent, des chiffres, « . », « - » ou « _ ».`;
  }
  return null;
}
