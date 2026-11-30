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

/** The cookie signing key, derived from PASSWORD_HASH so changing the password logs every session out. */
export function sessionKey(passwordHash) {
  return createHmac('sha256', passwordHash).update('session-key').digest();
}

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

export function sessionCookie(value) {
  return `${COOKIE}=${value}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_SECONDS}`;
}

export const clearCookie = `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`;

export function parseCookies(header) {
  const out = {};
  for (const part of String(header ?? '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

/** A same-origin path to go to after login; anything else becomes `/`. */
export function safeNext(next) {
  const s = String(next ?? '');
  if (!s.startsWith('/') || s.startsWith('//') || s.startsWith('/\\') || /[\r\n]/.test(s)) return '/';
  return s;
}
