-- À exécuter une fois dans la console SQL Neon (ou : psql "$DATABASE_URL" -f db/schema.sql).

-- Un profil = tout l'état de l'app (déjà vus, plateformes, filtres…) en un document JSON,
-- rangé sous `user:<identifiant>`.
create table if not exists user_profiles (
  user_sub text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);

-- Comptes identifiant + mot de passe (haché avec scrypt). `failures` / `locked_until` : blocage
-- temporaire après trop d'essais ratés.
create table if not exists users (
  username text primary key,
  password_hash text not null,
  failures int not null default 0,
  locked_until timestamptz,
  created_at timestamptz not null default now()
);

-- Anciennes tables (code de synchro, liens magiques), remplacées par les comptes :
drop table if exists profiles;
drop table if exists login_tokens;
