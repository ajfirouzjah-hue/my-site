// Security primitives: password hashing (scrypt), AES-256-GCM field encryption,
// blind indexes for exact-match lookup on encrypted fields, and HS256 tokens.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, envGet, localSecrets } from './config.mjs';

/* ----------------------------- master key ----------------------------- */

let cachedKey = null;

export function masterKey() {
  if (cachedKey) return cachedKey;
  const envKey = envGet('NASAB_MASTER_KEY');
  if (envKey && envKey.length >= 32) {
    cachedKey = crypto.createHash('sha256').update(envKey).digest();
    return cachedKey;
  }
  const keyFile = path.join(DATA_DIR, 'master.key');
  if (fs.existsSync(keyFile)) {
    cachedKey = Buffer.from(fs.readFileSync(keyFile, 'utf8').trim(), 'hex');
    if (cachedKey.length === 32) return cachedKey;
  }
  const local = localSecrets();
  if (typeof local.masterKey === 'string' && local.masterKey.length === 64) {
    const buf = Buffer.from(local.masterKey, 'hex');
    if (buf.length === 32) {
      cachedKey = buf;
      return cachedKey;
    }
  }
  cachedKey = crypto.randomBytes(32);
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(keyFile, cachedKey.toString('hex'), { encoding: 'utf8', mode: 0o600 });
  } catch {
    /* read-only filesystem / Workers: the key comes from env (NASAB_MASTER_KEY) */
  }
  return cachedKey;
}

const encKey = () => crypto.createHmac('sha256', masterKey()).update('nasab-field-enc-v1').digest();
const idxKey = () => crypto.createHmac('sha256', masterKey()).update('nasab-blind-index-v1').digest();

/* ----------------------------- passwords ------------------------------ */

export function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(String(password), salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt$16384$${salt.toString('base64')}$${hash.toString('base64')}`;
}

export function verifyPassword(password, stored) {
  try {
    const [scheme, n, saltB64, hashB64] = String(stored).split('$');
    if (scheme !== 'scrypt') return false;
    const salt = Buffer.from(saltB64, 'base64');
    const expected = Buffer.from(hashB64, 'base64');
    const actual = crypto.scryptSync(String(password), salt, expected.length, { N: Number(n), r: 8, p: 1 });
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

/* --------------------------- field encryption -------------------------- */

export function encryptField(plain) {
  if (plain === null || plain === undefined || plain === '') return null;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encKey(), iv);
  const ct = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString('base64')}.${tag.toString('base64')}.${ct.toString('base64')}`;
}

export function decryptField(payload) {
  if (!payload) return null;
  try {
    const [v, ivB64, tagB64, ctB64] = String(payload).split('.');
    if (v !== 'v1') return null;
    const decipher = crypto.createDecipheriv('aes-256-gcm', encKey(), Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(ctB64, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function blindIndex(value) {
  if (!value) return null;
  const norm = String(value).replace(/[^\d+]/g, '');
  return crypto.createHmac('sha256', idxKey()).update(norm).digest('hex').slice(0, 32);
}

export function maskPhone(phone) {
  if (!phone) return '';
  const s = String(phone);
  if (s.length <= 4) return '••••';
  return `${s.slice(0, 4)}•••${s.slice(-3)}`;
}

/* ------------------------------- tokens ------------------------------- */

const b64u = (input) => Buffer.from(input).toString('base64url');

export function signToken(payload, secret, ttlSeconds) {
  const now = Math.floor(Date.now() / 1000);
  const header = b64u(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64u(JSON.stringify({ ...payload, iat: now, exp: now + ttlSeconds, jti: crypto.randomUUID() }));
  const sig = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}

export function verifyToken(token, secret) {
  try {
    const [header, body, sig] = String(token).split('.');
    if (!header || !body || !sig) return null;
    const expected = crypto.createHmac('sha256', secret).update(`${header}.${body}`).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (payload.exp && payload.exp < Math.floor(Date.now() / 1000)) return null;
    return payload;
  } catch {
    return null;
  }
}

export function randomToken(bytes = 48) {
  return crypto.randomBytes(bytes).toString('base64url');
}

export function sha256(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}
