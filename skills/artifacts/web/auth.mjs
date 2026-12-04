// Password check and signed session cookie. Pure: node:crypto only.
import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

export const COOKIE = 'artifacts_session';
export const SESSION_SECONDS = 30 * 24 * 3600;
const SCRYPT = { N: 16384, r: 8, p: 1 };
const KEYLEN = 32;

const scryptAsync = (password, salt) =>
  new Promise((resolve, reject) => scrypt(password, salt, KEYLEN, SCRYPT, (err, key) => (err ? reject(err) : resolve(key))));

/** `scrypt:<saltHex>:<hashHex>`; the salt is the hex-decoded bytes. */
export async function hashPassword(password, salt = randomBytes(16)) {
  const key = await scryptAsync(String(password), salt);
  return `scrypt:${salt.toString('hex')}:${key.toString('hex')}`;
}

/** Throws when the stored hash is not `scrypt:<saltHex>:<hashHex>`. */
export function parsePasswordHash(stored) {
  const m = /^scrypt:([0-9a-f]+):([0-9a-f]{64})$/i.exec(String(stored ?? ''));
  if (!m) throw new Error('PASSWORD_HASH must be scrypt:<saltHex>:<hashHex> with a 32-byte hash');
  return { salt: Buffer.from(m[1], 'hex'), hash: Buffer.from(m[2], 'hex') };
}

export async function verifyPassword(password, stored) {
  const { salt, hash } = parsePasswordHash(stored);
  const key = await scryptAsync(String(password ?? ''), salt);
  return timingSafeEqual(key, hash);
}

/**
 * The cookie signing key: SESSION_KEY, 32 random bytes in hex, set by `artifacts deploy` and new with every new
 * password, so changing the password logs every session out. It is not derived from PASSWORD_HASH: the hash
 * shows in places a key must not (the function's configuration), and a key derived from it would let anyone
 * who reads it sign a cookie.
 */
export function parseSessionKey(hex) {
  if (!/^[0-9a-f]{64}$/i.test(String(hex ?? ''))) throw new Error('SESSION_KEY must be 32 bytes in hex (64 characters)');
  return Buffer.from(hex, 'hex');
}

export const newSessionKey = () => randomBytes(32).toString('hex');

const sign = (key, expiry) => createHmac('sha256', key).update(String(expiry)).digest('hex');

/** Cookie value `<expiryEpochSeconds>.<hmacHex>`. */
export function signSession(key, now = Date.now()) {
  const expiry = Math.floor(now / 1000) + SESSION_SECONDS;
  return `${expiry}.${sign(key, expiry)}`;
}

export function verifySession(key, value, now = Date.now()) {
  const m = /^(\d{1,12})\.([0-9a-f]{64})$/.exec(String(value ?? ''));
  if (!m) return false;
  const expiry = Number(m[1]);
  if (expiry * 1000 <= now) return false;
  return timingSafeEqual(Buffer.from(sign(key, expiry), 'hex'), Buffer.from(m[2], 'hex'));
}

// SameSite=None: html artifacts run in a sandbox with an opaque origin, so their relative requests (an <img> next to the
// html) are cross-site and a Lax cookie would not be sent. Safe only while no GET route changes state.
export function sessionCookie(value) {
  return `${COOKIE}=${value}; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=${SESSION_SECONDS}`;
}

export const clearCookie = `${COOKIE}=; HttpOnly; Secure; SameSite=None; Path=/; Max-Age=0`;

export function parseCookies(header) {
  const out = {};
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

const SELF = 'https://app.invalid';

/**
 * A same-origin path to go to after login; anything else becomes `/`. Resolves `next` the way a browser would, so
 * tricks like `/\t/evil.com` or `/\\evil.com` are caught, and returns only the resolved path. The resolved path must not
 * start with `//` either (`/.//evil.com` resolves to path `//evil.com`, which as a Location is another host).
 */
export function safeNext(next) {
  const s = String(next ?? '');
  if (!s.startsWith('/') || /[\x00-\x1f\x7f]/.test(s)) return '/';
  let url;
  try {
    url = new URL(s, SELF);
  } catch {
    return '/';
  }
  if (url.origin !== SELF || url.pathname.startsWith('//')) return '/';
  return url.pathname + url.search + url.hash;
}
