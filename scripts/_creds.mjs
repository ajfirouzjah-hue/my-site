// Test helper: reads seed-account passwords from the LOCAL, git-ignored secrets file
// (platform/data/local-secrets.json). No passwords are stored in the repository.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const FILE = process.env.NASAB_LOCAL_SECRETS_FILE || path.resolve(here, '../platform/data/local-secrets.json');

export function seedPw(email) {
  if (process.env.NASAB_SEED_PASSWORD) return process.env.NASAB_SEED_PASSWORD;
  try {
    const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    return (data.passwords && data.passwords[email]) || '';
  } catch {
    return '';
  }
}
