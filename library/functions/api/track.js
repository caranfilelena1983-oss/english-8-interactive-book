// POST /api/track  (signed-in teachers only)   body: {"book", "id", "ex": {"<activity>": {...}}}
// The book reports what was used since its last report (assets/track.js): activities opened,
// checked (with the result), answers shown, audio played. One read and one write in KV.
//   204 counted (or already counted: the same report id may arrive twice)
//   400 not a report   401 access closed by the administrator   413 too large
//   503 could not be saved now: the book keeps the numbers and sends them again later
import { cleanBatch, mergeActivity, isBlocked } from '../_lib/kv.js';
import { shutOut } from './ping.js';

const MAX_BYTES = 64 * 1024;

function reply(status) {
  return new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
}

export async function onRequestPost({ request, env, data }) {
  const email = data && data.session && data.session.e;
  if (!email || !env || !env.LOGINS) return reply(503);
  let text;
  try { text = await request.text(); } catch { return reply(400); }
  if (text.length > MAX_BYTES) return reply(413);
  let batch;
  try { batch = cleanBatch(JSON.parse(text)); } catch { return reply(400); }
  if (!batch) return reply(400);
  try {
    if (await isBlocked(env.LOGINS, email)) return shutOut(request);
    await mergeActivity(env.LOGINS, email, batch);
  } catch (err) {
    console.error(`track failed: ${err && err.message}`);
    return reply(503);
  }
  return reply(204);
}

export function onRequestGet() {
  return new Response(null, { status: 405, headers: { Allow: 'POST', 'Cache-Control': 'no-store' } });
}
