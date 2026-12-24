// SQLite database (Node 22 built-in node:sqlite) — zero native dependencies.
// WAL mode + foreign keys; schema is compatible with a later PostgreSQL migration.
import fs from 'node:fs';
import crypto from 'node:crypto';
import { DATA_DIR, DB_FILE, ROLES, PERMISSIONS } from './config.mjs';
import { decryptField, blindIndex } from './crypto.mjs';

// v1.20: on Cloudflare Workers the database is a Durable Object SQLite storage and the
// Worker entry installs a synchronous DatabaseSync-compatible shim in
// globalThis.__NASAB_SQLITE_SHIM__ before importing this module. On Node we use node:sqlite.
const SQLITE_SHIM = globalThis.__NASAB_SQLITE_SHIM__ || null;
let DatabaseSync;
if (SQLITE_SHIM) {
  DatabaseSync = SQLITE_SHIM;
} else {
  ({ DatabaseSync } = await import('node:sqlite'));
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export const db = new DatabaseSync(SQLITE_SHIM ? ':worker:' : DB_FILE);
if (!SQLITE_SHIM) {
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  db.exec('PRAGMA synchronous = NORMAL;');
  db.exec('PRAGMA busy_timeout = 5000;');
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);

CREATE TABLE IF NOT EXISTS clans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  surname TEXT NOT NULL,
  village TEXT NOT NULL,
  region TEXT DEFAULT '',
  description TEXT DEFAULT '',
  color TEXT DEFAULT '#e8b56a',
  verified INTEGER DEFAULT 1,
  village_id INTEGER,
  elders TEXT DEFAULT '[]',
  surname_changes TEXT DEFAULT '[]',
  is_demo INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS villages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  region TEXT DEFAULT '',
  population INTEGER DEFAULT 0,
  households INTEGER DEFAULT 0,
  description TEXT DEFAULT '',
  contact_phone TEXT DEFAULT '',
  contact_email TEXT DEFAULT '',
  website TEXT DEFAULT '',
  type TEXT DEFAULT 'روستا',
  parent_id INTEGER,
  province TEXT DEFAULT 'مازندران',
  is_demo INTEGER DEFAULT 0,
  UNIQUE (name, type, parent_id)
);

CREATE TABLE IF NOT EXISTS village_tribes (
  village_id INTEGER NOT NULL REFERENCES villages(id) ON DELETE CASCADE,
  clan_id INTEGER NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  is_primary INTEGER DEFAULT 1,
  PRIMARY KEY (village_id, clan_id)
);

CREATE TABLE IF NOT EXISTS tribe_links (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clan_a INTEGER NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  clan_b INTEGER NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  shared_members INTEGER DEFAULT 0,
  note TEXT DEFAULT '',
  UNIQUE (clan_a, clan_b)
);

CREATE TABLE IF NOT EXISTS contact_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_user INTEGER,
  to_member INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  clan_id INTEGER,
  message TEXT DEFAULT '',
  status TEXT DEFAULT 'pending' CHECK(status IN ('pending','done','rejected')),
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS members (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clan_id INTEGER NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  first_name TEXT NOT NULL,
  last_name TEXT NOT NULL,
  gender TEXT NOT NULL CHECK(gender IN ('male','female')),
  birth_date TEXT,
  death_date TEXT,
  generation INTEGER DEFAULT 0,
  photo_url TEXT,
  residence TEXT,
  occupation TEXT,
  bio TEXT,
  phone_enc TEXT,
  phone_hash TEXT,
  national_id_enc TEXT,
  code TEXT UNIQUE,
  privacy TEXT DEFAULT 'public' CHECK(privacy IN ('public','members','private')),
  status TEXT DEFAULT 'verified' CHECK(status IN ('verified','pending','archived')),
  is_demo INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_members_clan ON members(clan_id);
CREATE INDEX IF NOT EXISTS idx_members_name ON members(last_name, first_name);
CREATE INDEX IF NOT EXISTS idx_members_status ON members(status);
CREATE INDEX IF NOT EXISTS idx_members_phone_hash ON members(phone_hash);

CREATE TABLE IF NOT EXISTS relations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clan_id INTEGER NOT NULL,
  from_member INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  to_member INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  type TEXT NOT NULL CHECK(type IN ('parent','spouse')),
  UNIQUE(from_member, to_member, type)
);
CREATE INDEX IF NOT EXISTS idx_relations_clan ON relations(clan_id);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  phone_enc TEXT,
  phone_hash TEXT,
  status TEXT DEFAULT 'active' CHECK(status IN ('active','suspended')),
  failed_attempts INTEGER DEFAULT 0,
  locked_until TEXT,
  last_login_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- v1.22: one-time codes for phone-number login
CREATE TABLE IF NOT EXISTS otp_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone_hash TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  attempts INTEGER DEFAULT 0,
  used_at TEXT,
  ip TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_otp_phone ON otp_codes(phone_hash, created_at);

-- v1.22: short-lived OAuth state values (Google login CSRF protection)
CREATE TABLE IF NOT EXISTS oauth_states (
  state TEXT PRIMARY KEY,
  expires_at TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  description TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS permissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  group_name TEXT DEFAULT ''
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS user_roles (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  clan_id INTEGER DEFAULT NULL,
  PRIMARY KEY (user_id, role_id, clan_id)
);
CREATE INDEX IF NOT EXISTS idx_user_roles_user ON user_roles(user_id);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash TEXT UNIQUE NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  user_agent TEXT,
  ip TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_refresh_user ON refresh_tokens(user_id);

CREATE TABLE IF NOT EXISTS pages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  excerpt TEXT DEFAULT '',
  body TEXT NOT NULL,
  status TEXT DEFAULT 'published' CHECK(status IN ('published','draft')),
  clan_id INTEGER,
  author_id INTEGER,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  audience TEXT DEFAULT 'all' CHECK(audience IN ('all','clan','role','user')),
  clan_id INTEGER,
  role_key TEXT,
  user_id INTEGER,
  priority TEXT DEFAULT 'normal' CHECK(priority IN ('normal','important','urgent')),
  created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notification_reads (
  notification_id INTEGER NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (notification_id, user_id)
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  actor TEXT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  detail TEXT,
  ip TEXT,
  clan_id INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at);

CREATE TABLE IF NOT EXISTS backups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  filename TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  note TEXT DEFAULT '',
  created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ethnicities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT UNIQUE NOT NULL,
  name TEXT NOT NULL,
  color TEXT DEFAULT '#e8b56a',
  description TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS places (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('village','county','city','country')),
  province TEXT DEFAULT '',
  country TEXT DEFAULT 'ایران',
  UNIQUE (name, type, province)
);

CREATE TABLE IF NOT EXISTS clan_managers (
  clan_id INTEGER NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (clan_id, user_id)
);

CREATE TABLE IF NOT EXISTS clan_groups (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  clan_id INTEGER NOT NULL REFERENCES clans(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  root_member_id INTEGER,
  note TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS profile_edit_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  member_id INTEGER NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  clan_id INTEGER,
  changes TEXT DEFAULT '{}',
  action TEXT DEFAULT 'update' CHECK(action IN ('update','hide','delete')),
  status TEXT DEFAULT 'pending' CHECK(status IN ('pending','approved','rejected')),
  reviewer_id INTEGER,
  review_note TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now')),
  reviewed_at TEXT
);

CREATE TABLE IF NOT EXISTS village_officials (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  village_id INTEGER NOT NULL REFERENCES villages(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('dehyar','council_chair','council_member')),
  name TEXT NOT NULL,
  phone TEXT DEFAULT '',
  email TEXT DEFAULT '',
  bio TEXT DEFAULT '',
  user_id INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS village_managers (
  village_id INTEGER NOT NULL REFERENCES villages(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT DEFAULT 'village_manager',
  PRIMARY KEY (village_id, user_id)
);

CREATE TABLE IF NOT EXISTS village_announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  village_id INTEGER NOT NULL REFERENCES villages(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  priority TEXT DEFAULT 'normal',
  created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS tickets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT,
  subject TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'other',
  department TEXT NOT NULL DEFAULT 'support',
  recipient_type TEXT NOT NULL DEFAULT 'department',
  recipient_user_id INTEGER,
  priority TEXT NOT NULL DEFAULT 'normal',
  status TEXT NOT NULL DEFAULT 'open',
  created_by INTEGER,
  created_name TEXT DEFAULT '',
  created_email TEXT DEFAULT '',
  assigned_to INTEGER,
  last_reply_at TEXT,
  last_reply_by INTEGER,
  closed_at TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS ticket_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ticket_id INTEGER NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_user_id INTEGER,
  author_name TEXT NOT NULL,
  author_role TEXT NOT NULL DEFAULT 'creator',
  body TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_ticket_messages_ticket ON ticket_messages(ticket_id);
CREATE INDEX IF NOT EXISTS idx_tickets_status ON tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_creator ON tickets(created_by);

CREATE TABLE IF NOT EXISTS contact_messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT DEFAULT '',
  subject TEXT DEFAULT '',
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT DEFAULT (datetime('now'))
);

-- v1.24: every authenticated visit/API access is logged (for privacy & complaint traceability)
CREATE TABLE IF NOT EXISTS visits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER,
  method TEXT DEFAULT 'GET',
  path TEXT NOT NULL,
  target_type TEXT DEFAULT '',
  target_id TEXT DEFAULT '',
  ip TEXT DEFAULT '',
  user_agent TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_visits_user ON visits(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_visits_created ON visits(created_at);

-- v1.24: who viewed which person's details (only creator / super admin / security team can read)
CREATE TABLE IF NOT EXISTS member_views (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  viewer_user_id INTEGER NOT NULL,
  member_id INTEGER NOT NULL,
  context TEXT DEFAULT 'detail',
  ip TEXT DEFAULT '',
  user_agent TEXT DEFAULT '',
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_member_views_viewer ON member_views(viewer_user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_member_views_member ON member_views(member_id, created_at);
`;

// v1.14: legacy tables carried CHECK(region IN ('east','west')) and villages.name was globally
// UNIQUE, which blocked the province/county/district/city/village hierarchy (same name in
// different types, e.g. county «بابل» + city «بابل»). Rebuild those tables without the legacy
// constraints while preserving ids and all data.
function rebuildLegacyTables() {
  const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE type='table' AND name IN ('clans','villages')").all();
  const legacy = tables.filter((t) => /CHECK\s*\(\s*region/i.test(t.sql || '') || /name\s+TEXT\s+UNIQUE/i.test(t.sql || '') || (t.name === 'villages' && /UNIQUE\s*\(\s*name\s*,\s*type\s*\)/i.test(t.sql || '')));
  if (!legacy.length) return;
  const pragmaFk = db.prepare('PRAGMA foreign_keys').get();
  db.exec('PRAGMA foreign_keys = OFF;');
  try {
    db.exec('BEGIN IMMEDIATE;');
    if (legacy.some((t) => t.name === 'clans')) {
      const cols = db.prepare('PRAGMA table_info(clans)').all().map((c) => c.name);
      db.exec(`CREATE TABLE clans_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        slug TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        surname TEXT NOT NULL,
        village TEXT NOT NULL,
        region TEXT DEFAULT '',
        description TEXT DEFAULT '',
        color TEXT DEFAULT '#e8b56a',
        verified INTEGER DEFAULT 1,
        village_id INTEGER,
        elders TEXT DEFAULT '[]',
        surname_changes TEXT DEFAULT '[]',
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        parent_clan_id INTEGER,
        ethnicity_id INTEGER,
        origin_tags TEXT DEFAULT '[]',
        martyrs TEXT DEFAULT '[]',
        honors TEXT DEFAULT '[]',
        residence_tags TEXT DEFAULT '[]'
      );`);
      const keep = cols.filter((c) => !['parent_clan_id', 'ethnicity_id', 'origin_tags', 'martyrs', 'honors', 'residence_tags'].includes(c) || cols.includes(c));
      db.exec(`INSERT INTO clans_new (${keep.join(', ')}) SELECT ${keep.join(', ')} FROM clans;`);
      db.exec('DROP TABLE clans;');
      db.exec('ALTER TABLE clans_new RENAME TO clans;');
    }
    if (legacy.some((t) => t.name === 'villages')) {
      const cols = db.prepare('PRAGMA table_info(villages)').all().map((c) => c.name);
      db.exec(`CREATE TABLE villages_new (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        region TEXT DEFAULT '',
        population INTEGER DEFAULT 0,
        households INTEGER DEFAULT 0,
        description TEXT DEFAULT '',
        contact_phone TEXT DEFAULT '',
        contact_email TEXT DEFAULT '',
        website TEXT DEFAULT '',
        type TEXT DEFAULT 'روستا',
        parent_id INTEGER,
        province TEXT DEFAULT 'مازندران',
        UNIQUE (name, type, parent_id)
      );`);
      const want = ['id', 'name', 'region', 'population', 'households', 'description', 'contact_phone', 'contact_email', 'website', 'type', 'parent_id', 'province'];
      const keep = want.filter((c) => cols.includes(c));
      db.exec(`INSERT INTO villages_new (${keep.join(', ')}) SELECT ${keep.join(', ')} FROM villages;`);
      db.exec('DROP TABLE villages;');
      db.exec('ALTER TABLE villages_new RENAME TO villages;');
    }
    db.exec('COMMIT;');
  } catch (err) {
    try { db.exec('ROLLBACK;'); } catch { /* ignore */ }
    throw err;
  } finally {
    if (pragmaFk && pragmaFk.foreign_keys) db.exec('PRAGMA foreign_keys = ON;');
  }
}

// v1.21: bump when SCHEMA or migrations change. When meta.schema_version already matches,
// initSchema() returns immediately (saves DDL + PRAGMA table_info scans on every boot / cold start).
const SCHEMA_VERSION = 5;

export function initSchema() {
  try {
    const row = get("SELECT value FROM meta WHERE key = 'schema_version'");
    if (row && Number(row.value) === SCHEMA_VERSION) return;
  } catch {
    /* fresh database: meta table does not exist yet */
  }
  db.exec(SCHEMA);
  rebuildLegacyTables();
  // lightweight migration for databases created before clan-scoped audit logs
  const cols = db.prepare('PRAGMA table_info(audit_logs)').all().map((c) => c.name);
  if (!cols.includes('clan_id')) db.exec('ALTER TABLE audit_logs ADD COLUMN clan_id INTEGER');

  // v1.2 migrations: villages, unique member codes, elders and surname changes
  const clanCols = db.prepare('PRAGMA table_info(clans)').all().map((c) => c.name);
  if (!clanCols.includes('village_id')) db.exec('ALTER TABLE clans ADD COLUMN village_id INTEGER');
  if (!clanCols.includes('elders')) db.exec("ALTER TABLE clans ADD COLUMN elders TEXT DEFAULT '[]'");
  if (!clanCols.includes('surname_changes')) db.exec("ALTER TABLE clans ADD COLUMN surname_changes TEXT DEFAULT '[]'");
  for (const [col, def] of [['parent_clan_id','INTEGER'],['ethnicity_id','INTEGER'],['origin_tags',"TEXT DEFAULT '[]'"],['martyrs',"TEXT DEFAULT '[]'"],['honors',"TEXT DEFAULT '[]'"],['residence_tags',"TEXT DEFAULT '[]'"]]) {
    if (!clanCols.includes(col)) db.exec(`ALTER TABLE clans ADD COLUMN ${col} ${def}`);
  }
  const memberCols = db.prepare('PRAGMA table_info(members)').all().map((c) => c.name);
  if (!memberCols.includes('residence_country')) db.exec("ALTER TABLE members ADD COLUMN residence_country TEXT DEFAULT 'ایران'");
  if (!memberCols.includes('code')) db.exec('ALTER TABLE members ADD COLUMN code TEXT');
  if (!memberCols.includes('residence_type')) db.exec("ALTER TABLE members ADD COLUMN residence_type TEXT DEFAULT 'روستا'");
  const missing = db.prepare("SELECT id, clan_id FROM members WHERE code IS NULL OR code = ''").all();
  const upd = db.prepare('UPDATE members SET code = ? WHERE id = ?');
  for (const m of missing) {
    const suffix = crypto.createHash('sha256').update(`nasab:${m.id}`).digest('hex').slice(0, 4).toUpperCase();
    upd.run(`BP-${m.clan_id}-${m.id}-${suffix}`, m.id);
  }
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_members_code ON members(code)');
  // v1.13: legacy Bandpey-east/west data is cleared; columns stay only as unused legacy storage.
  try { db.exec("UPDATE clans SET region = '' WHERE region IS NOT NULL AND region != ''"); } catch { /* ignore */ }
  try { db.exec("UPDATE villages SET region = '' WHERE region IS NOT NULL AND region != ''"); } catch { /* ignore */ }
  const villageCols = db.prepare('PRAGMA table_info(villages)').all().map((c) => c.name);
  for (const [col, def] of [['contact_phone', "TEXT DEFAULT ''"], ['contact_email', "TEXT DEFAULT ''"], ['website', "TEXT DEFAULT ''"], ['type', "TEXT DEFAULT 'روستا'"], ['parent_id', 'INTEGER'], ['province', "TEXT DEFAULT 'مازندران'"]]) {
    if (!villageCols.includes(col)) db.exec(`ALTER TABLE villages ADD COLUMN ${col} ${def}`);
  }
  // v1.22: phone login — add users.phone_hash and backfill it from the encrypted phone numbers
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('phone_hash')) db.exec('ALTER TABLE users ADD COLUMN phone_hash TEXT');
  db.exec('CREATE INDEX IF NOT EXISTS idx_users_phone_hash ON users(phone_hash)');
  const needPhoneHash = db.prepare("SELECT id, phone_enc FROM users WHERE (phone_hash IS NULL OR phone_hash = '') AND phone_enc IS NOT NULL AND phone_enc != ''").all();
  for (const u of needPhoneHash) {
    try {
      const plain = decryptField(u.phone_enc);
      if (plain) run('UPDATE users SET phone_hash = ? WHERE id = ?', blindIndex(plain), u.id);
    } catch {
      /* ignore rows that cannot be decrypted */
    }
  }
  // v1.24: demo-data labeling (is_demo) + visits/member_views tables + RBAC standard sync
  for (const tbl of ['clans', 'members', 'villages']) {
    const cols = db.prepare(`PRAGMA table_info(${tbl})`).all().map((c) => c.name);
    if (!cols.includes('is_demo')) db.exec(`ALTER TABLE ${tbl} ADD COLUMN is_demo INTEGER DEFAULT 0`);
  }
  // every row that existed before this migration is seed/demo data → label it as test data
  run('UPDATE clans SET is_demo = 1 WHERE is_demo IS NULL OR is_demo = 0');
  run('UPDATE members SET is_demo = 1 WHERE is_demo IS NULL OR is_demo = 0');
  run('UPDATE villages SET is_demo = 1 WHERE is_demo IS NULL OR is_demo = 0');
  // synchronise the built-in roles & permissions with the access-level standard in config.mjs
  for (const [key, name, group] of PERMISSIONS) {
    run('INSERT OR IGNORE INTO permissions (key, name, group_name) VALUES (?, ?, ?)', key, name, group);
  }
  const permId = Object.fromEntries(db.prepare('SELECT id, key FROM permissions').all().map((r) => [r.key, r.id]));
  for (const role of ROLES) {
    run('INSERT OR IGNORE INTO roles (key, name, description) VALUES (?, ?, ?)', role.key, role.name, role.description);
    const roleRow = get('SELECT id FROM roles WHERE key = ?', role.key);
    if (roleRow) {
      db.exec(`DELETE FROM role_permissions WHERE role_id = ${Number(roleRow.id)}`);
      for (const p of role.permissions) {
        if (permId[p]) run('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)', roleRow.id, permId[p]);
      }
    }
  }
  // the bootstrap admin account is the platform creator (highest level)
  const adminUser = get("SELECT id FROM users WHERE email = 'admin@nasab.local'");
  const creatorRole = get("SELECT id FROM roles WHERE key = 'creator'");
  if (adminUser && creatorRole) {
    run("DELETE FROM user_roles WHERE user_id = ? AND clan_id IS NULL AND role_id IN (SELECT id FROM roles WHERE key IN ('super_admin','creator'))", adminUser.id);
    run('INSERT OR IGNORE INTO user_roles (user_id, role_id, clan_id) VALUES (?, ?, NULL)', adminUser.id, creatorRole.id);
  }
  run("INSERT OR REPLACE INTO meta (key, value) VALUES ('schema_version', ?)", String(SCHEMA_VERSION));
}

export function tx(fn) {
  // Durable Object SQLite forbids raw BEGIN/COMMIT via SQL; the shim exposes transactionSync.
  if (typeof db.transactionSync === 'function') return db.transactionSync(fn);
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      /* ignore */
    }
    throw err;
  }
}

export const all = (sql, ...params) => db.prepare(sql).all(...params);
export const get = (sql, ...params) => db.prepare(sql).get(...params);
export const run = (sql, ...params) => {
  const r = db.prepare(sql).run(...params);
  return { changes: Number(r.changes), lastInsertRowid: Number(r.lastInsertRowid) };
};

export function audit({ userId = null, actor = 'system', action, entity = '', entityId = '', detail = '', ip = '', clanId = null }) {
  try {
    run(
      'INSERT INTO audit_logs (user_id, actor, action, entity, entity_id, detail, ip, clan_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      userId,
      actor,
      action,
      entity,
      String(entityId ?? ''),
      typeof detail === 'string' ? detail : JSON.stringify(detail),
      ip,
      clanId,
    );
  } catch {
    /* audit must never break the request */
  }
}

export function getSetting(key, fallback = null) {
  const row = get('SELECT value FROM settings WHERE key = ?', key);
  return row ? row.value : fallback;
}

export function setSetting(key, value) {
  run('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, String(value));
}
