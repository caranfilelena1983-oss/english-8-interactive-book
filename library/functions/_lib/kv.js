// KV namespace LOGINS:
//   u:<email>  -> {"email","first","last","count"}  (ISO dates; the record is also stored as
//                 key metadata, so the admin page lists everything without one read per key)
//   rl:<ip>    -> {"n": failed attempts, "exp": unix seconds}; expires 15 minutes after the
//                 first failure (later failures do not extend the window)
//   st:used    -> {"n": teachers who have signed in at least once, "at": unix seconds of the count}
//   st:online  -> {"<email>": last seen, unix seconds} of the teachers on the site right now
//   act:<email> -> what this teacher used in the books (see mergeActivity)
//   cfg:blocked -> {"<email>": ISO date} of the teachers the administrator has shut out
//   cfg:adminpw -> hash of the administrator's password once it was changed in the panel (_lib/admin.js)
// A u: record also carries what the teacher said about themselves (district, locality, name) and
// "geo", the place the network reported at the last sign-in ("City, Region, CC").
// The two st: keys feed the public counters on the sign-in page ("Teachers online", "Teachers
// used"). They are kept as single keys so that showing the counters costs two reads and no list.

export const RATE_MAX = 10;        // failed attempts allowed per window
export const RATE_WINDOW = 15 * 60; // seconds
export const ONLINE_WINDOW = 10 * 60; // a teacher counts as online for this long after the last sign of life
export const SEEN_STEP = 4 * 60;      // ...which is written at most this often per teacher (KV writes are scarce)
export const USED_RECOUNT = 3600;     // the "used" number is counted again from the login records this often

export function normalizeEmail(email) {
  return String(email ?? '').trim().toLowerCase();
}

/** Basic shape check: one @, a dot in the domain, no spaces, sane length. */
export function validEmail(email) {
  return email.length <= 254 && /^[^\s@"<>(),;:\\]+@[^\s@"<>(),;:\\]+\.[^\s@"<>(),;:\\.]{2,}$/.test(email);
}

/** One line of plain text: no control characters, single spaces, at most `max` characters. */
export function cleanText(v, max) {
  return String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}

/**
 * Writes a u: record. The record doubles as key metadata (so a list shows every teacher without
 * one read per key), but metadata may not exceed 1024 bytes: a longer record goes without it and
 * is read on demand.
 */
async function putUser(kv, rec) {
  const body = JSON.stringify(rec);
  const small = new TextEncoder().encode(body).length <= 1000;
  await kv.put(`u:${rec.email}`, body, small ? { metadata: rec } : {});
}

export async function getUser(kv, email) {
  return kv.get(`u:${normalizeEmail(email)}`, 'json');
}

/** "City, Region, CC" as Cloudflare saw the request's network; '' when it does not say. */
export function geoOf(request) {
  const cf = (request && request.cf) || {};
  return [cleanText(cf.city, 60), cleanText(cf.region, 60), cleanText(cf.country, 2)].filter(Boolean).join(', ');
}

export async function recordLogin(kv, email, nowIso, geo = '') {
  const e = normalizeEmail(email);
  const key = `u:${e}`;
  const prev = await kv.get(key, 'json');
  const rec = prev
    ? { ...prev, email: e, first: prev.first || nowIso, last: nowIso, count: (Number(prev.count) || 0) + 1 }
    : { email: e, first: nowIso, last: nowIso, count: 1 };
  if (geo) rec.geo = geo;
  await putUser(kv, rec);
  if (!prev) {            // a new teacher: the public counter grows at once (an exact recount follows later)
    const used = await kv.get('st:used', 'json');
    if (used && Number.isFinite(Number(used.n))) await kv.put('st:used', JSON.stringify({ n: Number(used.n) + 1, at: used.at }));
  }
  return rec;
}

/** How many different teachers have ever signed in (the number of u: records). */
export async function countTeachers(kv) {
  let n = 0;
  let cursor;
  do {
    const page = await kv.list({ prefix: 'u:', cursor });
    n += page.keys.length;
    cursor = page.list_complete ? undefined : page.cursor;
  } while (cursor);
  return n;
}

/** "Teachers used": the stored number; counted again when it is missing or older than an hour. */
export async function usedCount(kv, nowMs = Date.now()) {
  const now = Math.floor(nowMs / 1000);
  const rec = await kv.get('st:used', 'json');
  if (rec && Number.isFinite(Number(rec.n)) && now - Number(rec.at) < USED_RECOUNT) return Number(rec.n);
  const n = await countTeachers(kv);
  await kv.put('st:used', JSON.stringify({ n, at: now }));
  return n;
}

/** Note that this teacher is on the site now. Writes at most once per SEEN_STEP per teacher. */
export async function touchOnline(kv, email, nowMs = Date.now()) {
  const e = normalizeEmail(email);
  if (!e) return false;
  const now = Math.floor(nowMs / 1000);
  const map = (await kv.get('st:online', 'json')) || {};
  if (now - (Number(map[e]) || 0) < SEEN_STEP) return false;
  const fresh = {};
  for (const [k, t] of Object.entries(map)) if (now - Number(t) < ONLINE_WINDOW) fresh[k] = Number(t);
  fresh[e] = now;
  await kv.put('st:online', JSON.stringify(fresh));
  return true;
}

/** "Teachers online": how many teachers gave a sign of life in the last ONLINE_WINDOW. */
export async function onlineCount(kv, nowMs = Date.now()) {
  const now = Math.floor(nowMs / 1000);
  const map = (await kv.get('st:online', 'json')) || {};
  return Object.values(map).filter((t) => now - Number(t) < ONLINE_WINDOW).length;
}

export async function rateCheck(kv, ip, nowMs = Date.now()) {
  const rec = await kv.get(`rl:${ip}`, 'json');
  return { blocked: !!rec && rec.exp > Math.floor(nowMs / 1000) && rec.n >= RATE_MAX };
}

export async function rateFail(kv, ip, nowMs = Date.now()) {
  const key = `rl:${ip}`;
  const now = Math.floor(nowMs / 1000);
  const prev = await kv.get(key, 'json');
  const exp = prev && prev.exp > now ? prev.exp : now + RATE_WINDOW;
  const rec = { n: (prev && prev.exp > now ? prev.n : 0) + 1, exp };
  // KV needs an expiration at least 60 s ahead.
  await kv.put(key, JSON.stringify(rec), exp - now >= 60 ? { expiration: exp } : { expirationTtl: 60 });
}

// ---------------------------------------------------------------- who the teacher is

export const PROFILE_MAX = { district: 60, locality: 80, name: 80 };

/** { district, locality, name } from anything the page sent: plain one-line strings, trimmed. */
export function cleanProfile(input) {
  const src = input && typeof input === 'object' ? input : {};
  return {
    district: cleanText(src.district, PROFILE_MAX.district),
    locality: cleanText(src.locality, PROFILE_MAX.locality),
    name: cleanText(src.name, PROFILE_MAX.name),
  };
}

/** The library asks once where the teacher works: until both the district and the locality are known. */
export function profileNeeded(rec) {
  return !(rec && rec.district && rec.locality);
}

export async function saveProfile(kv, email, profile, nowIso) {
  const e = normalizeEmail(email);
  const prev = (await kv.get(`u:${e}`, 'json')) || { email: e, first: nowIso, last: nowIso, count: 0 };
  const rec = { ...prev, email: e, ...cleanProfile(profile) };
  await putUser(kv, rec);
  return rec;
}

// ---------------------------------------------------------------- teachers shut out

export const BLOCK_KEY = 'cfg:blocked';

export async function blockedMap(kv) {
  const map = await kv.get(BLOCK_KEY, 'json');
  return map && typeof map === 'object' ? map : {};
}

export async function isBlocked(kv, email) {
  const e = normalizeEmail(email);
  return !!e && Object.prototype.hasOwnProperty.call(await blockedMap(kv), e);
}

export async function setBlocked(kv, email, on, nowIso) {
  const e = normalizeEmail(email);
  const map = await blockedMap(kv);
  if (on) map[e] = nowIso; else delete map[e];
  await kv.put(BLOCK_KEY, JSON.stringify(map));
  if (on) {                 // off the "online" list at once
    const online = (await kv.get('st:online', 'json')) || {};
    if (e in online) { delete online[e]; await kv.put('st:online', JSON.stringify(online)); }
  }
  return map;
}

// ---------------------------------------------------------------- what a teacher used
//
// act:<email> -> {
//   "email", "upd": ISO date of the last report,
//   "books": { "<book id>": { "ex": { "<activity id>": {
//       "o": times opened, "c": times checked, "b"/"t": best result (correct of total),
//       "k": times the answers were shown, "a": times the audio was played,
//       "d": last day it was used } } } },
//   "days": { "YYYY-MM-DD": actions that day }   (the last DAYS_KEPT days with any),
//   "lb": the last report ids (a report that arrives twice is counted once)
// }
// The book collects these numbers in the browser and reports every few minutes
// (assets/track.js -> POST /api/track): one read and one write per report.

export const BATCH_MAX_IDS = 400;   // activities in one report
export const BOOK_MAX_IDS = 3000;   // activities remembered per book
export const DAYS_KEPT = 120;
const COUNTERS = ['o', 'c', 'k', 'a'];
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,47}$/;
const BOOK_RE = /^[a-z0-9][a-z0-9-]{0,39}$/;

function whole(v, max) {
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n > 0 ? Math.min(n, max) : 0;
}

/** A report as the server accepts it, or null: { book, id, ex: { activity: {o,c,k,a,b,t} } }. */
export function cleanBatch(input) {
  if (!input || typeof input !== 'object') return null;
  const book = String(input.book ?? '');
  const id = String(input.id ?? '');
  if (!BOOK_RE.test(book) || !ID_RE.test(id) || !input.ex || typeof input.ex !== 'object') return null;
  const ex = {};
  let n = 0;
  for (const [key, raw] of Object.entries(input.ex)) {
    if (n >= BATCH_MAX_IDS) break;
    if (!ID_RE.test(key) || !raw || typeof raw !== 'object') continue;
    const one = {};
    for (const c of COUNTERS) { const v = whole(raw[c], 1000); if (v) one[c] = v; }
    const t = whole(raw.t, 500);
    if (t) { one.t = t; one.b = Math.min(whole(raw.b, 500), t); }
    if (!Object.keys(one).length) continue;
    ex[key] = one;
    n++;
  }
  return n ? { book, id, ex } : null;
}

const DAY_FORMAT = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Chisinau', year: 'numeric', month: '2-digit', day: '2-digit' });

/** The calendar day in Moldova, "YYYY-MM-DD". */
export function dayOf(ms) {
  return DAY_FORMAT.format(new Date(ms));
}

/** Adds one report to the teacher's record. false when this report was already counted. */
export async function mergeActivity(kv, email, batch, nowMs = Date.now()) {
  const e = normalizeEmail(email);
  const key = `act:${e}`;
  const rec = (await kv.get(key, 'json')) || { email: e, books: {}, days: {}, lb: [] };
  rec.books = rec.books && typeof rec.books === 'object' ? rec.books : {};
  rec.days = rec.days && typeof rec.days === 'object' ? rec.days : {};
  rec.lb = Array.isArray(rec.lb) ? rec.lb : [];
  if (rec.lb.includes(batch.id)) return false;

  const day = dayOf(nowMs);
  const book = rec.books[batch.book] || (rec.books[batch.book] = { ex: {} });
  book.ex = book.ex && typeof book.ex === 'object' ? book.ex : {};
  let actions = 0;
  let known = Object.keys(book.ex).length;
  for (const [id, add] of Object.entries(batch.ex)) {
    let cur = book.ex[id];
    if (!cur) {
      if (known >= BOOK_MAX_IDS) continue;
      cur = book.ex[id] = {};
      known++;
    }
    for (const c of COUNTERS) {
      if (add[c]) { cur[c] = (Number(cur[c]) || 0) + add[c]; actions += add[c]; }
    }
    // the best result so far: the larger share of correct answers wins
    if (add.t && (!cur.t || add.b / add.t >= (Number(cur.b) || 0) / cur.t)) { cur.b = add.b; cur.t = add.t; }
    cur.d = day;
  }
  rec.days[day] = (Number(rec.days[day]) || 0) + actions;
  const days = Object.keys(rec.days).sort();
  for (const old of days.slice(0, Math.max(0, days.length - DAYS_KEPT))) delete rec.days[old];
  rec.lb = [...rec.lb, batch.id].slice(-8);
  rec.email = e;
  rec.upd = new Date(nowMs).toISOString();
  await kv.put(key, JSON.stringify(rec));
  return true;
}

// ---------------------------------------------------------------- the administrator's lists

export const TEACHERS_PAGE = 20; // teachers per request: one list plus one read each stays far below the platform's limits

/** One page of teachers, each with what they used: { teachers: [{...u record, act}], cursor }. */
export async function teachersPage(kv, cursor, limit = TEACHERS_PAGE) {
  const page = await kv.list({ prefix: 'u:', cursor: cursor || undefined, limit });
  const teachers = await Promise.all(page.keys.map(async (k) => {
    const rec = k.metadata && k.metadata.email ? k.metadata : await kv.get(k.name, 'json');
    if (!rec || !rec.email) return null;
    return { ...rec, act: await kv.get(`act:${rec.email}`, 'json') };
  }));
  return { teachers: teachers.filter(Boolean), cursor: page.list_complete ? null : page.cursor };
}

/** Forgets a teacher: the sign-in record and everything they used. A block, if any, stays. */
export async function deleteTeacher(kv, email) {
  const e = normalizeEmail(email);
  await kv.delete(`u:${e}`);
  await kv.delete(`act:${e}`);
  await kv.delete('st:used');             // counted again on the next look at the sign-in page
  const online = (await kv.get('st:online', 'json')) || {};
  if (e in online) { delete online[e]; await kv.put('st:online', JSON.stringify(online)); }
}
