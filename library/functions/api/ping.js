// POST /api/ping  (signed-in teachers only: the middleware has checked the session)
// A sign of life from an open library or book page (assets/presence.js sends one every few
// minutes while the tab is visible). Keeps the "Teachers online" counter true. 204, or 401 with
// the session cookie cleared when the administrator has closed this teacher's access (the page
// then goes back to the sign-in page).
import { touchOnline, isBlocked } from '../_lib/kv.js';
import { clearedCookie } from '../_lib/session.js';

export function shutOut(request) {
  return new Response(null, { status: 401, headers: { 'Set-Cookie': clearedCookie(request), 'Cache-Control': 'no-store' } });
}

export async function onRequestPost({ request, env, data }) {
  const email = data && data.session && data.session.e;
  if (email && env && env.LOGINS) {
    try {
      if (await isBlocked(env.LOGINS, email)) return shutOut(request);
      await touchOnline(env.LOGINS, email);
    } catch (err) { console.error(`ping failed: ${err && err.message}`); }
  }
  return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });
}

export function onRequestGet() {
  return new Response(null, { status: 405, headers: { Allow: 'POST', 'Cache-Control': 'no-store' } });
}
