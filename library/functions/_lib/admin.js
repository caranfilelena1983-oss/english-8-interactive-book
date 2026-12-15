// The administrator's sign-in (the panel at /admin and everything under /api/admin/).
//
// Who:      the e-mail(s) in ADMIN_EMAIL (comma or space separated).
// Password: ADMIN_PASSWORD (a secret, like ACCESS_CODE) until the administrator changes it in the
//           panel; from then on only a salted PBKDF2 hash is kept, in KV at "cfg:adminpw", and
//           the secret no longer opens the panel. Deleting that key brings the secret back.
// Session:  the eb_admin cookie, signed with SESSION_SECRET: { e, iat, c: passwordId, r: 'admin' }.
//           c names the password it was issued under, so a changed password signs everybody out.
import { verifySession, readCookie, safeEqual, ADMIN_COOKIE, ADMIN_MAX_AGE } from './session.js';
import { normalizeEmail } from './kv.js';

export const PW_KEY = 'cfg:adminpw';
export const PW_ITERATIONS = 100000; // the most Web Crypto on Workers accepts for PBKDF2
export const PW_MIN = 10;
export const PW_MAX = 200;

const enc = new TextEncoder();

function hex(bytes) {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function unhex(str) {
  const out = new Uint8Array(str.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(str.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function sha256hex(text) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

async function pbkdf2(password, saltHex, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: unhex(saltHex), iterations }, key, 256));
}

/** The administrators' e-mails (lower-case). Empty when the panel is not configured. */
export function adminEmails(env) {
  return String((env && env.ADMIN_EMAIL) || '').split(/[\s,;]+/).map(normalizeEmail).filter(Boolean);
}

export function isAdminEmail(env, email) {
  const e = normalizeEmail(email);
  return !!e && adminEmails(env).includes(e);
}

/** The stored hash of a password set in the panel, or null. */
async function storedPassword(env) {
  if (!env || !env.LOGINS) return null;
  const rec = await env.LOGINS.get(PW_KEY, 'json');
  return rec && typeof rec.hash === 'string' && typeof rec.salt === 'string' && /^[0-9a-f]{64}$/.test(rec.hash)
    && /^([0-9a-f]{2})+$/.test(rec.salt) ? rec : null;
}

/** Names the current password without revealing it; null when there is none (nobody gets in). */
export async function passwordId(env) {
  const rec = await storedPassword(env);
  if (rec) return `k${rec.hash.slice(0, 16)}`;
  const pw = String((env && env.ADMIN_PASSWORD) || '');
  return pw ? `e${(await sha256hex(`admin:${pw}`)).slice(0, 16)}` : null;
}

/** Entered password vs the current one (constant-time). */
export async function passwordOk(env, entered) {
  const given = String(entered ?? '');
  if (!given || given.length > PW_MAX) return false;
  const rec = await storedPassword(env);
  if (rec) return safeEqual(await pbkdf2(given, rec.salt, Number(rec.iter) || PW_ITERATIONS), rec.hash);
  const pw = String((env && env.ADMIN_PASSWORD) || '');
  return !!pw && safeEqual(given, pw);
}

/** Why a new password is refused ('short' | 'long'), or null when it is fine. */
export function passwordProblem(password) {
  const p = String(password ?? '');
  if (p.length < PW_MIN) return 'short';
  if (p.length > PW_MAX) return 'long';
  return null;
}

/** Keeps only the hash of the new password; returns its id (for the fresh session cookie). */
export async function setPassword(env, password, nowIso = new Date().toISOString()) {
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await pbkdf2(String(password), salt, PW_ITERATIONS);
  await env.LOGINS.put(PW_KEY, JSON.stringify({ salt, hash, iter: PW_ITERATIONS, at: nowIso }));
  return `k${hash.slice(0, 16)}`;
}

/** The signed-in administrator of the request ({ e, iat, c, r }), or null. */
export async function getAdmin(request, env) {
  if (!env || !env.SESSION_SECRET || !adminEmails(env).length) return null;
  const payload = await verifySession(readCookie(request, ADMIN_COOKIE), env.SESSION_SECRET, undefined, ADMIN_MAX_AGE);
  if (!payload || payload.r !== 'admin' || !isAdminEmail(env, payload.e)) return null;
  let id;
  try { id = await passwordId(env); } catch { return null; } // cannot read the password record: fail closed
  if (!id || !(await safeEqual(payload.c, id))) return null;
  return payload;
}

/** A state-changing admin call must come from the panel itself (same origin). */
export function sameOrigin(request) {
  const origin = request.headers.get('Origin');
  return !!origin && origin === new URL(request.url).origin;
}

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...headers },
  });
}
