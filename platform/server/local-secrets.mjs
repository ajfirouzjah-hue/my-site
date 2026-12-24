// Local-only secrets: seed account passwords are generated/read from
// platform/data/local-secrets.json (git-ignored, outside the repository).
// On Cloudflare Workers there is no filesystem; seeded users get an ephemeral random password
// (nobody knows it) and sign in with phone OTP / Google / admin-issued passwords.
import crypto from 'node:crypto';
import { localSecrets, saveLocalSecrets } from './config.mjs';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
function randomPassword(len = 16) {
  let out = '';
  for (let i = 0; i < len; i++) out += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return out;
}

/** Returns the local password for a seeded user, creating and persisting one on first use. */
export function seedPasswordFor(email) {
  const s = localSecrets();
  const map = s.passwords && typeof s.passwords === 'object' && s.passwords ? s.passwords : {};
  if (typeof map[email] === 'string' && map[email].length >= 8) return map[email];
  const envPass = process.env.NASAB_SEED_PASSWORD;
  const pass = envPass && envPass.length >= 8 ? envPass : randomPassword();
  map[email] = pass;
  saveLocalSecrets({ passwords: map });
  return pass;
}

/** Ensures the local secrets file has a password for every given email. */
export function ensureSeedPasswords(emails) {
  for (const email of emails) seedPasswordFor(email);
}
