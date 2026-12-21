// POST /api/logout → efface le cookie de session.
import { logoutCookie } from '../lib/auth.js';

export async function POST(request) {
  return new Response(null, { status: 204, headers: { 'set-cookie': logoutCookie(request) } });
}
