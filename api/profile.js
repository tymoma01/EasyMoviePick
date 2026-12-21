// GET /api/profile         → { user, data, updatedAt } du compte connecté (data: null s'il n'a encore rien),
//                             ou { user: null } sans session
// PUT /api/profile  {data} → enregistre le profil du compte connecté
// PUT : 401 sans session ; 503 si DATABASE_URL ou AUTH_SECRET manquent
// (le client reste alors en localStorage seul).
import { neon } from '@neondatabase/serverless';
import { handle, json, HttpError } from '../lib/tmdb.js';
import { requireUser, sessionUser } from '../lib/auth.js';

const MAX_BYTES = 256 * 1024; // garde-fou pour le quota gratuit Neon

const db = () => neon(process.env.DATABASE_URL);

export const GET = handle(async (q, request) => {
  const user = await sessionUser(request);
  if (!user) return json({ user: null });
  const [row] = await db()`select data, updated_at from user_profiles where user_sub = ${user.sub}`;
  return json({ user, data: row?.data ?? null, updatedAt: row?.updated_at ?? null });
});

export const PUT = handle(async (q, request) => {
  const user = await requireUser(request);
  const body = await request.text();
  if (body.length > MAX_BYTES) throw new HttpError(413, 'Tes données dépassent 256 Ko et ne peuvent plus être sauvegardées : retire des titres de « Déjà vus ».');
  let data;
  try {
    ({ data } = JSON.parse(body));
  } catch {
    throw new HttpError(400, 'Données reçues illisibles (JSON invalide).');
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, 'Données reçues illisibles (un objet « data » est attendu).');
  const [row] = await db()`
    insert into user_profiles (user_sub, data) values (${user.sub}, ${JSON.stringify(data)}::jsonb)
    on conflict (user_sub) do update set data = excluded.data, updated_at = now()
    returning updated_at`;
  return json({ updatedAt: row.updated_at });
});
