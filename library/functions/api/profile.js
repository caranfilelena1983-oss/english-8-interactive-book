// /api/profile  (signed-in teachers only): where the teacher works.
//   GET  -> {"district", "locality", "name", "need": true when the library should ask}
//   POST {"district", "locality", "name"} -> the saved profile (district and locality are required)
// Asked once on the "My books" page (assets/profile.js); the administrator's panel shows it.
import { getUser, saveProfile, cleanProfile, profileNeeded, isBlocked } from '../_lib/kv.js';
import { shutOut } from './ping.js';

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

function view(rec) {
  const p = cleanProfile(rec);
  return { ...p, need: profileNeeded(p) };
}

export async function onRequestGet({ env, data }) {
  const email = data && data.session && data.session.e;
  if (!email || !env || !env.LOGINS) return json({ error: 'unavailable' }, 503);
  // a KV error must not make the library nag: the page asks only on a clear "need"
  try { return json(view(await getUser(env.LOGINS, email))); } catch (err) {
    console.error(`profile read failed: ${err && err.message}`);
    return json({ error: 'unavailable' }, 503);
  }
}

export async function onRequestPost({ request, env, data }) {
  const email = data && data.session && data.session.e;
  if (!email || !env || !env.LOGINS) return json({ error: 'unavailable' }, 503);
  let body;
  try { body = JSON.parse((await request.text()).slice(0, 4096)); } catch { return json({ error: 'bad' }, 400); }
  const profile = cleanProfile(body);
  if (profileNeeded(profile)) return json({ error: 'incomplete' }, 400);
  try {
    if (await isBlocked(env.LOGINS, email)) return shutOut(request);
    return json(view(await saveProfile(env.LOGINS, email, profile, new Date().toISOString())));
  } catch (err) {
    console.error(`profile save failed: ${err && err.message}`);
    return json({ error: 'unavailable' }, 503);
  }
}
