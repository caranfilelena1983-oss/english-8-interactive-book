// Signed session cookie for the teacher library (Web Crypto only: runs on Workers and in Node).
//
// Cookie value: base64url(JSON payload) + "." + base64url(HMAC-SHA256(secret, first part)).
// Payload: { e: e-mail, iat: issued-at in seconds, c: codeHash(ACCESS_CODE) }.
// A token is valid only when the signature checks out and it is at most 30 days old; the
// middleware also compares `c` with the hash of the *current* code, so changing ACCESS_CODE
// logs everybody out.

export const COOKIE = 'eb_session';
export const MAX_AGE = 30 * 24 * 3600; // seconds

// The administrator's own cookie (see _lib/admin.js): payload { e, iat, c: id of the admin
// password, r: 'admin' }. It opens /api/admin/* only; the library still needs a teacher session.
export const ADMIN_COOKIE = 'eb_admin';
export const ADMIN_MAX_AGE = 14 * 24 * 3600; // seconds

const enc = new TextEncoder();
const dec = new TextDecoder();

function b64url(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function unb64url(str) {
  if (!/^[A-Za-z0-9_-]+$/.test(str)) throw new Error('bad base64url');
  const pad = str.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((str.length + 3) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

async function sha256(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

/** Codes are compared trimmed and case-insensitive. */
export function normalizeCode(code) {
  return String(code ?? '').trim().toLowerCase();
}

/** First 16 hex chars of SHA-256 of the normalized code (identifies "which code" without revealing it). */
export async function codeHash(code) {
  const d = await sha256(normalizeCode(code));
  return [...d.slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time comparison of two strings via their equal-length SHA-256 digests. */
export async function safeEqual(a, b) {
  const [x, y] = await Promise.all([sha256(String(a ?? '')), sha256(String(b ?? ''))]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x[i] ^ y[i];
  return diff === 0;
}

/** Entered code vs the configured ACCESS_CODE (trimmed, case-insensitive, constant-time). */
export async function codesEqual(entered, actual) {
  const want = normalizeCode(actual);
  if (!want) return false; // no code configured: nobody gets in
  return safeEqual(normalizeCode(entered), want);
}

export async function signSession(payload, secret) {
  if (!secret) throw new Error('SESSION_SECRET is not set');
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(body)));
  return `${body}.${b64url(sig)}`;
}

/** Returns the payload, or null when the token is malformed, forged, signed with another secret or too old. */
export async function verifySession(token, secret, nowSec = Math.floor(Date.now() / 1000), maxAge = MAX_AGE) {
  if (!secret || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  try {
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), unb64url(parts[1]), enc.encode(parts[0]));
    if (!ok) return null;
    const payload = JSON.parse(dec.decode(unb64url(parts[0])));
    if (!payload || typeof payload.e !== 'string' || typeof payload.iat !== 'number' || typeof payload.c !== 'string') return null;
    if (payload.iat > nowSec + 300) return null; // issued in the future
    if (nowSec - payload.iat > maxAge) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Reads one cookie from the Cookie header. */
export function readCookie(request, name = COOKIE) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

/** Plain http on localhost (wrangler pages dev) cannot keep a Secure cookie in every browser. */
export function isLocal(request) {
  const host = new URL(request.url).hostname;
  return host === 'localhost' || host === '127.0.0.1' || host === '[::1]' || host.endsWith('.localhost');
}

export function sessionCookie(token, request) {
  return `${COOKIE}=${token}; Path=/; Max-Age=${MAX_AGE}; HttpOnly; SameSite=Lax${isLocal(request) ? '' : '; Secure'}`;
}

export function clearedCookie(request) {
  return `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${isLocal(request) ? '' : '; Secure'}`;
}

export function adminCookie(token, request) {
  return `${ADMIN_COOKIE}=${token}; Path=/; Max-Age=${ADMIN_MAX_AGE}; HttpOnly; SameSite=Strict${isLocal(request) ? '' : '; Secure'}`;
}

export function clearedAdminCookie(request) {
  return `${ADMIN_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict${isLocal(request) ? '' : '; Secure'}`;
}

/** The current, valid session of the request, or null (also null when secrets are missing). */
export async function getSession(request, env) {
  if (!env || !env.SESSION_SECRET || !normalizeCode(env.ACCESS_CODE)) return null;
  const payload = await verifySession(readCookie(request), env.SESSION_SECRET);
  if (!payload || payload.r) return null; // a role token (the administrator's) is never a teacher session
  if (!(await safeEqual(payload.c, await codeHash(env.ACCESS_CODE)))) return null;
  return payload;
}
