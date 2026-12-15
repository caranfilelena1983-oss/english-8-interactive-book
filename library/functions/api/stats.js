// GET /api/stats  (public: numbers only, shown on the sign-in page)
//   -> {"online": teachers on the site in the last 10 minutes, "used": teachers who have ever signed in}
// Best effort like the login log: a KV error gives zeros, never an error page.
import { onlineCount, usedCount } from '../_lib/kv.js';

export async function onRequestGet({ env }) {
  let online = 0;
  let used = 0;
  if (env && env.LOGINS) {
    try { used = await usedCount(env.LOGINS); } catch (err) { console.error(`stats: used failed: ${err && err.message}`); }
    try { online = await onlineCount(env.LOGINS); } catch (err) { console.error(`stats: online failed: ${err && err.message}`); }
  }
  // someone who is online has signed in, so "used" is never below "online"
  if (used < online) used = online;
  return new Response(JSON.stringify({ online, used }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'public, max-age=30' },
  });
}
