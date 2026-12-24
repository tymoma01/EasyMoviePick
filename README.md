# Ce soir je regarde…

Tire au sort un film ou une série dispo sur **mes** plateformes de streaming (France), en évitant ce que j'ai déjà vu.

## Lancer en local

```sh
cp .env.example .env   # renseigner TMDB_TOKEN ou TMDB_API_KEY (+ OMDB_API_KEY, optionnel)
npm install
npm run dev            # http://localhost:5173
```

React + Vite, Node ≥ 22. En dev, un plugin Vite (`vite.config.js`) sert aussi les routes `api/`.

## Déployer (Vercel)

Importer le repo sur Vercel (preset « Vite ») et définir `TMDB_API_KEY` / `OMDB_API_KEY`
dans les variables d'environnement. Le front est buildé dans `dist/`, `api/*.js` devient des fonctions serverless.

## Structure

| Fichier | Rôle |
|---|---|
| `api/random.js` | `/api/random?type=&providers=&minRating=&maxRuntime=` → une page `/discover` aléatoire (≤ 500), mélangée |
| `api/details.js` | `/api/details?type=&id=` → fiche FR + IMDb id + plateformes FR (1 appel TMDB) + notes OMDb |
| `api/watchlist.js` | `/api/watchlist?items=movie:603\|tv:1399&providers=` → pour chaque titre de la liste « à voir », mes plateformes FR qui l'incluent dans l'abonnement |
| `api/providers.js` | `/api/providers` → plateformes FR (films + séries) pour l'écran réglages |
| `lib/tmdb.js` | client TMDB (clé v3 ou jeton v4), helpers |
| `src/App.jsx` | écran principal, logique de tirage, stockage `localStorage` |
| `src/components/` | ticket (fiche du titre tiré), bascule Film/Série, réglages, toast |

**Tirage** : le serveur renvoie ~20 candidats d'une page aléatoire ; le client écarte les « déjà vus » et
les « Autre » de la session, puis pioche dedans. Résultat : 1 appel `/api/random` pour ~20 tirages,
et OMDb n'est appelé que sur le titre affiché.

**Liste « à voir »** : Réglages → À voir (recherche, ou import d'une liste collée, un titre par ligne).
Dès qu'elle contient des titres du type affiché, le tirage commence par un ticket « De ma liste », affiché en premier, pioché au hasard
parmi ceux pas encore vus et dispo sur mes plateformes (sinon, on montre les trois autres comme avant).

**Stockage** : `localStorage` — `emp.seen` (`{tmdb_id, type, titre, date_ajout, statut}`),
`emp.watchlist` (liste « à voir » : `{tmdb_id, type, titre, poster, year, date_ajout}`), `emp.providers`, `emp.filters` (dont `exclude` : genres toujours exclus), `emp.type`. La liste des déjà vus est consultable/éditable dans les réglages.

**Comptes et synchro (optionnels)** : avec `DATABASE_URL` et `AUTH_SECRET`, on peut créer un compte
identifiant + mot de passe (`api/account.js`, scrypt, blocage 15 min après 10 échecs, changement de mot de passe dans Réglages → Compte). Un appareil neuf
propose de se connecter ou de créer son compte (ou de continuer sans), et Réglages → Compte permet de se
connecter / déconnecter. Connecté, `src/sync.js` récupère le profil au démarrage et renvoie tout l'état
~1,5 s après chaque changement (`api/profile.js`, table `user_profiles` : un document JSON par compte).
Session dans un cookie HttpOnly signé (`lib/auth.js`, 180 jours). Pas d'e-mail : un mot de passe oublié
ne peut pas être réinitialisé. Sans ces variables, tout reste en localStorage.

Mise en place :
1. Vercel → Storage → *Neon* (offre gratuite) et relier au projet : `DATABASE_URL` est ajoutée toute seule.
   Pour le dev local, copier cette valeur dans `.env`.
2. Dans la console SQL Neon, exécuter `db/schema.sql`.
3. Dans Vercel : `AUTH_SECRET` (`openssl rand -base64 32`).

## Attributions

Le pied de page mentionne JustWatch (obligatoire pour les données de disponibilité), OMDb et TMDB.
À faire : remplacer le lien texte « TMDB » par un logo officiel
(https://www.themoviedb.org/about/logos-attribution).

## PWA

Icône SVG uniquement : OK sur Android/Chrome. Pour une icône propre sur iOS, ajouter un `apple-touch-icon` PNG 180×180.
