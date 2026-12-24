// نَسَب بندپی — local all-in-one server (API + static SPA) for testing on one machine.
// Production topology (load balancer, PostgreSQL, Redis, object storage, KMS) is
// documented in platform/docs/01-architecture.md; this file is the single-node profile.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { memberCode, relationBetween, memberStats, nameOf } from './kinship.mjs';

const ADULT_SQL = "(birth_date IS NULL OR birth_date = '' OR birth_date <= date('now','-18 years'))";
import {
  DIST_DIR,
  BACKUP_DIR,
  UPLOAD_DIR,
  PORT,
  HOST,
  JWT_SECRET,
  ACCESS_TTL,
  REFRESH_TTL_DAYS,
  REFRESH_COOKIE,
  MAX_LOGIN_ATTEMPTS,
  LOCK_MINUTES,
  ROLES,
  ROLE_LEVELS,
  envGet,
  OTP_TTL_SECONDS,
  OTP_MAX_ATTEMPTS,
  SMS_WEBHOOK_URL,
  GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET,
  GOOGLE_REDIRECT_URI,
  GOOGLE_AUTH_URL,
  GOOGLE_TOKEN_URL,
  GOOGLE_USERINFO_URL,
  GOOGLE_ENABLED,
  SEED_USERS,
} from './config.mjs';
import { db, initSchema, all, get, run, tx, audit, getSetting, setSetting } from './db.mjs';
import {
  hashPassword,
  verifyPassword,
  encryptField,
  decryptField,
  blindIndex,
  maskPhone,
  signToken,
  verifyToken,
  randomToken,
  sha256,
  safeEqual,
} from './crypto.mjs';
import { ensureSeeded } from './seed.mjs';
import { ensureSeedPasswords } from './local-secrets.mjs';

// v1.20: dual runtime support.
// - Node (default): node:http server + filesystem + node:sqlite.
// - Cloudflare Workers (Durable Object, platform/worker/worker.mjs): the Worker entry installs
//   Web Request/Response shims and calls handleRequest(); there is no filesystem, no child_process
//   and no node:http server, and uploads live in Durable Object SQL storage (globalThis.__NASAB_STORAGE__).
const IS_WORKER = Boolean(globalThis.__NASAB_WORKER_RUNTIME__);
const http = IS_WORKER ? null : (await import('node:http')).default;
const spawn = IS_WORKER ? null : (await import('node:child_process')).spawn;
const REMOTE_STORAGE = globalThis.__NASAB_STORAGE__ || null;

/* ====================================================================== */
/*  Boot                                                                   */
/* ====================================================================== */

let bootMs = 0;
export function bootstrapDatabase() {
  const t0 = Date.now();
  initSchema();
  const seeded = ensureSeeded();
  // v1.24: make sure the local (git-ignored) secrets file holds a password for every bootstrap account,
  // even when the database already existed (otherwise seed logins would have no known password locally).
  try { ensureSeedPasswords(SEED_USERS.map((u) => u.email)); } catch { /* read-only fs / Workers: no-op */ }
  bootMs = Date.now() - t0;
  return seeded;
}

let seededNow = false;
if (!IS_WORKER) {
  seededNow = bootstrapDatabase();
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
}

const serverStart = Date.now();
const VERSION = '1.24.0';
const COOKIE_SECURE = envGet('NASAB_SECURE_COOKIES') === '1';
const ALLOWED_ORIGINS = new Set(
  (envGet('NASAB_ALLOWED_ORIGINS') || 'http://127.0.0.1:5173,http://localhost:5173,http://127.0.0.1:4173,http://localhost:4173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
);

/* ====================================================================== */
/*  Small helpers                                                          */
/* ====================================================================== */

const json = (res, status, data, headers = {}) => {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(body);
};

class HttpError extends Error {
  constructor(status, message, code = 'error') {
    super(message);
    this.status = status;
    this.code = code;
  }
}
const bad = (message, code = 'bad_request') => new HttpError(400, message, code);
const unauthorized = (message = 'برای این عملیات باید وارد شوید.') => new HttpError(401, message, 'unauthorized');
const forbidden = (message = 'شما به این بخش دسترسی ندارید.') => new HttpError(403, message, 'forbidden');
const notFound = (message = 'مورد درخواستی پیدا نشد.') => new HttpError(404, message, 'not_found');

const clientIp = (req) => String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

function readBody(req, limit = 2_000_000) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
        reject(new HttpError(413, 'حجم درخواست بیش از حد مجاز است.', 'payload_too_large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(bad('بدنه‌ی درخواست JSON معتبر نیست.'));
      }
    });
    req.on('error', reject);
  });
}

function parseCookies(req) {
  const out = {};
  for (const part of String(req.headers.cookie || '').split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function setRefreshCookie(res, token) {
  const maxAge = REFRESH_TTL_DAYS * 24 * 3600;
  const parts = [
    `${REFRESH_COOKIE}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/api/auth',
    `Max-Age=${maxAge}`,
  ];
  if (COOKIE_SECURE) parts.push('Secure');
  const hint = `nasab_session=1; SameSite=Strict; Path=/; Max-Age=${maxAge}${COOKIE_SECURE ? '; Secure' : ''}`;
  res.setHeader('Set-Cookie', [parts.join('; '), hint]);
}

function clearRefreshCookie(res) {
  res.setHeader('Set-Cookie', [
    `${REFRESH_COOKIE}=; HttpOnly; SameSite=Strict; Path=/api/auth; Max-Age=0`,
    'nasab_session=; SameSite=Strict; Path=/; Max-Age=0',
  ]);
}

const str = (v, max = 500) => (v === null || v === undefined ? '' : String(v).trim().slice(0, max));
const isEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(v || ''));
const isDate = (v) => {
  if (v === null || v === '') return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return false;
  const [y, m, d] = String(v).split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
};
const toInt = (v, fallback = null) => {
  if (v === null || v === undefined || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
};
const clampInt = (v, min, max, fallback) => Math.min(max, Math.max(min, toInt(v, fallback) ?? fallback));

/* ====================================================================== */
/*  Upload storage (filesystem on Node, Durable Object SQL on Workers)     */
/* ====================================================================== */

function uploadExists(name) {
  if (REMOTE_STORAGE) return REMOTE_STORAGE.has(name);
  return fs.existsSync(path.join(UPLOAD_DIR, name));
}
function uploadWrite(name, buf) {
  if (REMOTE_STORAGE) return REMOTE_STORAGE.write(name, buf);
  fs.writeFileSync(path.join(UPLOAD_DIR, name), buf);
}
function uploadRead(name) {
  if (REMOTE_STORAGE) return REMOTE_STORAGE.read(name);
  return fs.readFileSync(path.join(UPLOAD_DIR, name));
}

/* ====================================================================== */
/*  Rate limiting (in-memory; Redis-backed in production)                  */
/* ====================================================================== */

const buckets = new Map();
function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  const b = buckets.get(key);
  if (!b || now > b.reset) {
    buckets.set(key, { count: 1, reset: now + windowMs });
    return true;
  }
  b.count += 1;
  return b.count <= limit;
}
setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets) if (now > b.reset) buckets.delete(k);
}, 60_000).unref();

/* ====================================================================== */
/*  Auth context & RBAC                                                    */
/* ====================================================================== */

function authContext(req) {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return null;
  const payload = verifyToken(token, JWT_SECRET);
  if (!payload || payload.typ !== 'access') return null;
  const user = get('SELECT id, email, name, status, last_login_at FROM users WHERE id = ?', payload.sub);
  if (!user || user.status !== 'active') return null;
  const roles = all(
    `SELECT r.key, r.name, ur.clan_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?`,
    user.id,
  );
  const perms = new Set(
    all(
      `SELECT DISTINCT p.key FROM user_roles ur
       JOIN role_permissions rp ON rp.role_id = ur.role_id
       JOIN permissions p ON p.id = rp.permission_id
       WHERE ur.user_id = ?`,
      user.id,
    ).map((r) => r.key),
  );
  const clanIds = new Set(roles.map((r) => r.clan_id).filter((c) => c !== null && c !== undefined).map(Number));
  const roleKeys = new Set(roles.map((r) => r.key));
  // v1.24 access-level standard: creator (5) > super_admin (4) > security (3) > staff (2) > member (1).
  // Custom roles inherit their level from the permissions they actually hold:
  // privacy:read → security (3), members:read/clans:write (with a clan) → staff (2).
  const isCreator = roleKeys.has('creator');
  const isSuper = isCreator || roles.some((r) => r.key === 'super_admin' && r.clan_id === null);
  const isTop = isCreator || roles.some((r) => r.key === 'super_admin' && r.clan_id === null);
  const isSecurity = roleKeys.has('security') || perms.has('privacy:read');
  const isStaffRole = roleKeys.has('clan_admin') || roleKeys.has('editor') || roleKeys.has('verifier')
    || (clanIds.size > 0 && perms.has('members:read'));
  const level = Math.max(
    1,
    ...roles.map((r) => ROLE_LEVELS[r.key] || 1),
    isTop ? ROLE_LEVELS.super_admin : 0,
    isSecurity ? ROLE_LEVELS.security : 0,
    isStaffRole ? ROLE_LEVELS.clan_admin : 0,
  );
  return { user, roles, perms, clanIds, isSuper, isCreator, isSecurity, isTop, level };
}

function requireAuth(ctx) {
  if (!ctx) throw unauthorized();
  return ctx;
}

function can(ctx, perm) {
  return Boolean(ctx && (ctx.isSuper || ctx.perms.has(perm)));
}

function canClan(ctx, perm, clanId) {
  if (!ctx || !can(ctx, perm)) return false;
  if (ctx.isSuper) return true;
  return ctx.clanIds.has(Number(clanId));
}

function requirePerm(ctx, perm, clanId = null) {
  if (!ctx) throw unauthorized();
  if (clanId !== null && clanId !== undefined) {
    if (!canClan(ctx, perm, clanId)) throw forbidden();
    return ctx;
  }
  if (!can(ctx, perm)) throw forbidden();
  return ctx;
}

// v1.24 access helpers
function isTop(ctx) {
  return Boolean(ctx && ctx.isTop);
}
/** Operations reserved for the two top levels: creator (سازنده) and super admin (مدیر کل). */
function requireTop(ctx, message = 'این عملیات فقط برای مدیر کل و سازنده مجاز است.') {
  if (!ctx) throw unauthorized();
  if (!isTop(ctx)) throw forbidden(message);
  return ctx;
}
function canPrivacy(ctx) {
  return Boolean(ctx && (ctx.isTop || ctx.perms.has('privacy:read')));
}
/** Privacy/visit reports: creator, super admin and the security team (تیم حراست). */
function requirePrivacy(ctx) {
  if (!ctx) throw unauthorized();
  if (!canPrivacy(ctx)) throw forbidden('دسترسی به گزارش‌های حراج خصوصی و بازدیدها مجاز نیست.');
  return ctx;
}
/** OTP test mode is OFF by default (production). It can only be enabled explicitly by env for tests
 *  or by the top-level admin in the SMS settings panel. */
function otpDebugEnabled() {
  const env = envGet('NASAB_OTP_DEBUG');
  if (env === '1') return true;
  if (env !== undefined && env !== '') return false;
  try {
    return getSetting('otp_debug', '0') === '1';
  } catch {
    return false;
  }
}
function logVisit(ctx, method, pathname, ip, ua, targetType = '', targetId = '') {
  try {
    if (!ctx || !ctx.user) return;
    run(
      'INSERT INTO visits (user_id, method, path, target_type, target_id, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?, ?)',
      ctx.user.id,
      String(method || 'GET').slice(0, 10),
      String(pathname || '').slice(0, 300),
      String(targetType || ''),
      String(targetId ?? ''),
      String(ip || '').slice(0, 80),
      String(ua || '').slice(0, 200),
    );
  } catch {
    /* logging must never break a request */
  }
}
function logMemberView(ctx, memberId, context, ip, ua) {
  try {
    if (!ctx || !ctx.user) return;
    run(
      'INSERT INTO member_views (viewer_user_id, member_id, context, ip, user_agent) VALUES (?, ?, ?, ?, ?)',
      ctx.user.id,
      Number(memberId),
      String(context || 'detail'),
      String(ip || '').slice(0, 80),
      String(ua || '').slice(0, 200),
    );
  } catch {
    /* ignore */
  }
}

function unreadCount(ctx) {
  if (!ctx) return 0;
  return visibleNotifications(ctx, true).length;
}

function profile(ctx) {
  return {
    id: ctx.user.id,
    email: ctx.user.email,
    name: ctx.user.name,
    roles: ctx.roles.map((r) => ({ key: r.key, name: r.name, clan_id: r.clan_id })),
    permissions: [...ctx.perms],
    clan_ids: [...ctx.clanIds],
    is_super: ctx.isSuper,
    is_creator: ctx.isCreator,
    is_security: ctx.isSecurity,
    is_top: ctx.isTop,
    level: ctx.level,
    unread: unreadCount(ctx),
  };
}

/* ====================================================================== */
/*  Sessions                                                               */
/* ====================================================================== */

function issueAccessToken(user) {
  return signToken({ sub: user.id, email: user.email, typ: 'access' }, JWT_SECRET, ACCESS_TTL);
}

function issueRefreshToken(userId, req, res) {
  const token = randomToken(48);
  const expiresAt = new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 3600 * 1000).toISOString();
  run(
    'INSERT INTO refresh_tokens (user_id, token_hash, expires_at, user_agent, ip) VALUES (?, ?, ?, ?, ?)',
    userId,
    sha256(token),
    expiresAt,
    String(req.headers['user-agent'] || '').slice(0, 200),
    clientIp(req),
  );
  setRefreshCookie(res, token);
  return token;
}

function rotateRefreshToken(req, res) {
  const cookies = parseCookies(req);
  const raw = cookies[REFRESH_COOKIE];
  if (!raw) throw unauthorized('نشست شما منقضی شده است.');
  const row = get('SELECT * FROM refresh_tokens WHERE token_hash = ?', sha256(raw));
  if (!row || row.revoked_at || new Date(row.expires_at).getTime() < Date.now()) {
    clearRefreshCookie(res);
    throw unauthorized('نشست شما منقضی شده است.');
  }
  const user = get('SELECT id, email, name, status FROM users WHERE id = ?', row.user_id);
  if (!user || user.status !== 'active') {
    clearRefreshCookie(res);
    throw unauthorized('حساب کاربری غیرفعال است.');
  }
  run("UPDATE refresh_tokens SET revoked_at = datetime('now') WHERE id = ?", row.id);
  issueRefreshToken(user.id, req, res);
  return user;
}

/* ====================================================================== */
/*  Serializers                                                            */
/* ====================================================================== */

function clanOut(row, staff = false) {
  const out = {
    id: row.id,
    slug: row.slug,
    name: row.name,
    surname: row.surname,
    village: row.village,
    description: row.description,
    color: row.color,
    verified: Boolean(row.verified),
    is_demo: Boolean(row.is_demo),
    member_count: Number(row.member_count ?? 0),
    parent_clan_id: row.parent_clan_id ?? null,
    parent_name: row.parent_name ?? null,
    ethnicity_id: row.ethnicity_id ?? null,
    ethnicity_name: row.ethnicity_name ?? null,
    origin_tags: (() => { try { return JSON.parse(row.origin_tags || '[]'); } catch { return []; } })(),
    densest_region: row.densest_region || row.village || '',
    sub_tribe_count: Number(row.sub_tribe_count ?? 0),
    // v1.24 privacy: manager emails are not public — only the creator / super admin get them
    managers: all('SELECT u.id, u.name, u.email FROM clan_managers cm JOIN users u ON u.id = cm.user_id WHERE cm.clan_id = ? ORDER BY u.name', row.id).map((m) =>
      staff ? m : { id: m.id, name: m.name },
    ),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  if (staff) {
    out.total_members = Number(row.total_members ?? 0);
    out.pending_count = Number(row.pending_count ?? 0);
  }
  return out;
}

function memberOut(row, includePii, canEdit = false) {
  const phonePlain = row.phone_enc ? decryptField(row.phone_enc) : null;
  return {
    id: row.id,
    clan_id: row.clan_id,
    code: row.code || null,
    first_name: row.first_name,
    last_name: row.last_name,
    full_name: `${row.first_name} ${row.last_name}`,
    gender: row.gender,
    birth_date: row.birth_date,
    death_date: row.death_date,
    generation: row.generation,
    photo_url: row.photo_url,
    residence: row.residence,
    residence_country: row.residence_country || 'ایران',
    residence_type: row.residence_type || 'روستا',
    occupation: row.occupation,
    bio: row.bio,
    privacy: row.privacy,
    status: row.status,
    is_demo: Boolean(row.is_demo),
    // v1.24: member mutations are reserved for the creator and super admin; the UI hides edit controls when false
    can_edit: Boolean(canEdit),
    // v1.24 privacy: contact details & national id are only returned to top levels (creator + super admin)
    has_phone: includePii ? Boolean(row.phone_enc) : false,
    has_national_id: includePii ? Boolean(row.national_id_enc) : false,
    phone: includePii ? phonePlain : null,
    national_id: includePii ? (row.national_id_enc ? decryptField(row.national_id_enc) : null) : null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/* ====================================================================== */
/*  Clans & trees                                                          */
/* ====================================================================== */

function clanTree(clanId, includeAll, detailed = true) {
  const clan = get('SELECT * FROM clans WHERE id = ?', clanId);
  if (!clan) return null;
  const where = includeAll
    ? "clan_id = ? AND status != 'archived'"
    : `clan_id = ? AND status != 'archived' AND privacy = 'public' AND status = 'verified' AND ${ADULT_SQL}`;
  const rows = all(
    `SELECT id, first_name, last_name, gender, birth_date, death_date, generation, photo_url, residence, occupation, bio, privacy, status, is_demo
     FROM members WHERE ${where} ORDER BY generation, birth_date, id`,
    clanId,
  );
  const visible = new Set(rows.map((r) => r.id));
  const rels = all('SELECT from_member, to_member, type FROM relations WHERE clan_id = ?', clanId).filter(
    (r) => visible.has(r.from_member) && visible.has(r.to_member),
  );
  const parents = new Map();
  const spouses = new Map();
  for (const r of rels) {
    if (r.type === 'parent') {
      if (!parents.has(r.to_member)) parents.set(r.to_member, []);
      parents.get(r.to_member).push(r.from_member);
    } else if (r.type === 'spouse') {
      if (!spouses.has(r.from_member)) spouses.set(r.from_member, []);
      if (!spouses.has(r.to_member)) spouses.set(r.to_member, []);
      spouses.get(r.from_member).push(r.to_member);
      spouses.get(r.to_member).push(r.from_member);
    }
  }
  const genCounter = new Map();
  const people = rows.map((r) => {
    const order = genCounter.get(r.generation) ?? 0;
    genCounter.set(r.generation, order + 1);
    const base = {
      id: String(r.id),
      name: `${r.first_name} ${r.last_name}`,
      gender: r.gender,
      generation: r.generation,
      is_demo: Boolean(r.is_demo),
      parents: (parents.get(r.id) || []).map(String),
      spouses: (spouses.get(r.id) || []).map(String),
      order,
    };
    // v1.24 privacy: guests only see names/structure; personal details require a logged-in session
    if (!detailed) return base;
    return {
      ...base,
      birth: r.birth_date || undefined,
      death: r.death_date || null,
      photo: r.photo_url || undefined,
      residence: r.residence || '',
      occupation: r.occupation || '',
      note: r.bio || '',
    };
  });
  return {
    clan: {
      id: clan.id,
      slug: clan.slug,
      name: clan.name,
      surname: clan.surname,
      village: clan.village,
      description: clan.description,
      color: clan.color,
      verified: Boolean(clan.verified),
      is_demo: Boolean(clan.is_demo),
    },
    people,
    meta: { total: people.length, mode: includeAll ? 'full' : 'public', detailed: Boolean(detailed), limited: !detailed },
  };
}

function staffCanSeeClan(ctx, clanId) {
  return Boolean(ctx && can(ctx, 'members:read') && (ctx.isSuper || ctx.clanIds.has(Number(clanId))));
}

/* ====================================================================== */
/*  Notifications helper                                                   */
/* ====================================================================== */

function visibleNotifications(ctx, onlyUnread = false) {
  if (!ctx) return [];
  const roleKeys = ctx.roles.map((r) => r.key);
  const clanIds = [...ctx.clanIds];
  const clauses = ["n.audience = 'all'", "(n.audience = 'user' AND n.user_id = ?)"];
  const params = [ctx.user.id];
  if (clanIds.length) {
    clauses.push(`(n.audience = 'clan' AND n.clan_id IN (${clanIds.map(() => '?').join(',')}))`);
    params.push(...clanIds);
  }
  if (roleKeys.length) {
    clauses.push(`(n.audience = 'role' AND n.role_key IN (${roleKeys.map(() => '?').join(',')}))`);
    params.push(...roleKeys);
  }
  if (ctx.isSuper) clauses.push('1 = 1');
  const where = `(${clauses.join(' OR ')})${onlyUnread ? ' AND nr.notification_id IS NULL' : ''}`;
  return all(
    `SELECT n.*, nr.read_at, u.name AS author_name
     FROM notifications n
     LEFT JOIN notification_reads nr ON nr.notification_id = n.id AND nr.user_id = ?
     LEFT JOIN users u ON u.id = n.created_by
     WHERE ${where}
     ORDER BY n.created_at DESC, n.id DESC LIMIT 100`,
    ctx.user.id,
    ...params,
  );
}

/* ====================================================================== */
/*  Backups                                                                */
/* ====================================================================== */

function createBackup(note, ctx) {
  if (IS_WORKER) throw new HttpError(503, 'پشتیبان‌گیری در استقرار Cloudflare در دسترس نیست (پایگاه‌داده در Durable Object نگهداری می‌شود).', 'not_supported');
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const filename = `nasab-backup-${stamp}-${crypto.randomBytes(2).toString('hex')}.db`;
  const file = path.join(BACKUP_DIR, filename);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  const buf = fs.readFileSync(file);
  const hash = crypto.createHash('sha256').update(buf).digest('hex');
  const r = run('INSERT INTO backups (filename, size_bytes, sha256, note, created_by) VALUES (?, ?, ?, ?, ?)', filename, buf.length, hash, str(note, 200), ctx?.user?.id ?? null);
  audit({ userId: ctx?.user?.id ?? null, actor: ctx?.user?.email ?? 'system', action: 'backup.create', entity: 'backup', entityId: r.lastInsertRowid, detail: { filename, size: buf.length }, ip: ctx?.ip ?? '' });
  return get('SELECT * FROM backups WHERE id = ?', r.lastInsertRowid);
}

/* ====================================================================== */
/*  Route table                                                            */
/* ====================================================================== */

const routes = [];
function route(method, pattern, handler) {
  const regex = new RegExp('^' + pattern.replace(/:[a-zA-Z]+/g, (m) => `(?<${m.slice(1)}>[^/]+)`) + '$');
  routes.push({ method, regex, handler });
}

/* ------------------------------- public -------------------------------- */

/* --------------------------- villages & kinship (v1.2) --------------------------- */

route('GET', '/api/villages', async (_params, { url, ctx }) => {
  const q = str(url.searchParams.get('q'), 80);
  const typeFilter = str(url.searchParams.get('type'), 30);
  const parentId = toInt(url.searchParams.get('parent_id'));
  const where = [];
  const args = [];
  if (q) { where.push('(v.name LIKE ? OR EXISTS (SELECT 1 FROM clans c WHERE c.village_id = v.id AND c.name LIKE ?))'); args.push(`%${q}%`, `%${q}%`); }
  if (typeFilter) { where.push('v.type = ?'); args.push(typeFilter); }
  if (parentId) { where.push('v.parent_id = ?'); args.push(parentId); }
  const rows = all(
    `SELECT v.*,
       (SELECT COUNT(*) FROM clans c WHERE c.village_id = v.id) AS clan_count,
       (SELECT COUNT(*) FROM members m JOIN clans c ON c.id = m.clan_id WHERE c.village_id = v.id AND m.status != 'archived') AS member_count,
       (SELECT name FROM villages p WHERE p.id = v.parent_id) AS parent_name,
       (SELECT COUNT(*) FROM villages ch WHERE ch.parent_id = v.id) AS children_count
     FROM villages v ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY CASE WHEN v.name = 'افرابن' THEN 0 ELSE 1 END, ${str(url.searchParams.get('sort'), 20) === 'population_asc' ? 'v.population ASC' : str(url.searchParams.get('sort'), 20) === 'name' ? 'v.name ASC' : 'v.population DESC'}, v.id`,
    ...args,
  );
  const top = isTop(ctx);
  const officialOut = (row) => (row ? (top ? row : { name: row.name }) : null);
  const items = rows.map((v) => ({
    ...v,
    dehyar: officialOut(get("SELECT name, phone, email FROM village_officials WHERE village_id = ? AND role = 'dehyar' LIMIT 1", v.id)),
    council_chair: officialOut(get("SELECT name, phone, email FROM village_officials WHERE village_id = ? AND role = 'council_chair' LIMIT 1", v.id)),
    officials_count: get('SELECT COUNT(*) AS c FROM village_officials WHERE village_id = ?', v.id).c,
    announcement_count: get('SELECT COUNT(*) AS c FROM village_announcements WHERE village_id = ?', v.id).c,
    tribes: all(
      `SELECT c.id, c.name, c.surname, c.color, c.elders,
         (SELECT COUNT(*) FROM members m WHERE m.clan_id = c.id AND m.status != 'archived') AS member_count
       FROM clans c WHERE c.village_id = ? ORDER BY c.id`,
      v.id,
    ).map((c) => ({ ...c, elders: (() => { try { return JSON.parse(c.elders || '[]'); } catch { return []; } })() })),
  }));
  return { items, stats: { villages: items.length, population: items.reduce((s, v) => s + v.population, 0), tribes: items.reduce((s, v) => s + v.clan_count, 0) } };
});

route('GET', '/api/members/lookup', async (_params, { url, ctx, ip, req }) => {
  requireAuth(ctx);
  const code = str(url.searchParams.get('code'), 40).toUpperCase();
  if (!code) throw bad('کد شناسه الزامی است.');
  const row = get('SELECT * FROM members WHERE code = ?', code);
  if (!row) throw notFound('عضوی با این کد پیدا نشد.');
  const staff = staffCanSeeClan(ctx, row.clan_id);
  if (!staff && (row.status !== 'verified' || row.privacy !== 'public' || isMinorMember(row))) throw notFound('عضوی با این کد پیدا نشد.');
  logMemberView(ctx, row.id, 'lookup', ip, String((req && req.headers && req.headers['user-agent']) || ''));
  const withId = toInt(url.searchParams.get('with_id'));
  const withCode = str(url.searchParams.get('with_code'), 40).toUpperCase();
  const other = withId ? get('SELECT id FROM members WHERE id = ?', withId) : withCode ? get('SELECT id FROM members WHERE code = ?', withCode) : null;
  const relation = other ? relationBetween(other.id, row.id) : null;
  const includePii = can(ctx, 'members:pii');
  return {
    member: memberOut(row, includePii),
    clan: get('SELECT id, name, surname, village, color FROM clans WHERE id = ?', row.clan_id),
    relation: relation ? { ...relation, other_id: other.id, other_name: nameOf(other.id) } : null,
    stats: memberStats(row.id),
  };
});

route('GET', '/api/search/people', async (_params, { url, ctx }) => {
  const q = str(url.searchParams.get('q'), 80);
  if (!q) return { items: [] };
  const like = `%${q}%`;
  const rows = all(
    `SELECT m.id, m.clan_id, m.first_name, m.last_name, m.birth_date, m.death_date, m.occupation, m.residence, m.code, m.generation, m.is_demo,
       c.name AS clan_name, c.surname AS clan_surname,
       (SELECT p.first_name || ' ' || p.last_name FROM relations r JOIN members p ON p.id = r.from_member
         WHERE r.to_member = m.id AND r.type = 'parent' LIMIT 1) AS father_name
     FROM members m JOIN clans c ON c.id = m.clan_id
     WHERE m.status = 'verified' AND m.privacy = 'public' AND (m.birth_date IS NULL OR m.birth_date = '' OR m.birth_date <= date('now','-18 years'))
       AND (m.first_name LIKE ? OR m.last_name LIKE ? OR m.code LIKE ? OR m.occupation LIKE ? OR m.residence LIKE ?
            OR c.surname LIKE ? OR c.name LIKE ?
            OR EXISTS (SELECT 1 FROM relations r JOIN members p ON p.id = r.from_member
                       WHERE r.to_member = m.id AND r.type = 'parent' AND (p.first_name LIKE ? OR p.last_name LIKE ?)))
     ORDER BY m.clan_id, m.generation, m.id LIMIT 40`,
    like, like, like, like, like, like, like, like, like,
  );
  // v1.24 privacy: only clan-scoped staff (members:read within the clan) or top levels receive personal
  // details (birth date, residence, code, father name); plain members get basic public identity only.
  const clanScopedStaff = Boolean(ctx && can(ctx, 'members:read') && (ctx.isSuper || ctx.clanIds.size > 0));
  const basic = (r) => ({ id: r.id, clan_id: r.clan_id, full_name: `${r.first_name} ${r.last_name}`, generation: r.generation, clan_name: r.clan_name, is_demo: Boolean(r.is_demo) });
  if (!clanScopedStaff) return { items: rows.map(basic), limited: true };
  return { items: rows.map((r) => ({ ...r, full_name: `${r.first_name} ${r.last_name}`, is_demo: Boolean(r.is_demo) })), limited: false };
});

route('GET', '/api/relations', async (_params, { url, ctx }) => {
  requireAuth(ctx);
  const from = toInt(url.searchParams.get('from'));
  const to = toInt(url.searchParams.get('to'));
  if (!from || !to) throw bad('شناسهی دو عضو لازم است.');
  const a = get('SELECT id FROM members WHERE id = ?', from);
  const b = get('SELECT id FROM members WHERE id = ?', to);
  if (!a || !b) throw notFound('یکی از اعضا پیدا نشد.');
  return { ...relationBetween(from, to), from, to, from_name: nameOf(from), to_name: nameOf(to) };
});

route('GET', '/api/relations/multi', async (_params, { url, ctx }) => {
  requireAuth(ctx);
  const withId = toInt(url.searchParams.get('with'));
  const ids = String(url.searchParams.get('ids') || '').split(',').map(toInt).filter(Boolean).slice(0, 30);
  if (!withId) throw bad('عضو مرجع لازم است.');
  return {
    with: withId,
    with_name: nameOf(withId),
    items: ids.map((id) => ({ id, name: nameOf(id), ...relationBetween(withId, id) })),
  };
});

route('GET', '/api/members/:id/stats', async (params, { ctx }) => {
  requireAuth(ctx);
  const id = toInt(params.id);
  if (!get('SELECT id FROM members WHERE id = ?', id)) throw notFound('عضو پیدا نشد.');
  return memberStats(id);
});

route('GET', '/api/clans/:id/details', async (params, { ctx }) => {
  // v1.24: the details payload (elders, martyrs, honors) is for logged-in users; guests get an empty payload
  const id = toInt(params.id);
  const clan = get('SELECT c.*, v.name AS village_name, v.population AS village_population, v.households AS village_households FROM clans c LEFT JOIN villages v ON v.id = c.village_id WHERE c.id = ?', id);
  if (!clan) throw notFound('طایفه پیدا نشد.');
  if (!ctx) return { clan: null, elders: [], surname_changes: [], origin_tags: [], martyrs: [], honors: [], residences: [], parent: null, sub_tribes: [], groups: [], ethnicity: null, related_tribes: [], village: null, login_required: true };
  let elders = [];
  let surnameChanges = [];
  try { elders = JSON.parse(clan.elders || '[]'); } catch { /* ignore */ }
  try { surnameChanges = JSON.parse(clan.surname_changes || '[]'); } catch { /* ignore */ }
  const parseJson = (v, fb) => { try { const x = JSON.parse(v || 'null'); return x ?? fb; } catch { return fb; } };
  const originTags = parseJson(clan.origin_tags, []);
  const martyrs = parseJson(clan.martyrs, []);
  const honors = parseJson(clan.honors, []);
  const residences = parseJson(clan.residence_tags, []);
  const parentClan = clan.parent_clan_id ? get('SELECT id, name, surname FROM clans WHERE id = ?', clan.parent_clan_id) : null;
  const subTribes = all('SELECT id, name, surname, color FROM clans WHERE parent_clan_id = ? ORDER BY id', id);
  const groups = all('SELECT g.*, m.first_name || \' \' || m.last_name AS root_name FROM clan_groups g LEFT JOIN members m ON m.id = g.root_member_id WHERE g.clan_id = ? ORDER BY g.id', id);
  const ethnicity = clan.ethnicity_id ? get('SELECT id, key, name, color FROM ethnicities WHERE id = ?', clan.ethnicity_id) : null;
  const elderRows = elders
    .map(toInt)
    .filter(Boolean)
    .map((mid) => {
      const row = get('SELECT * FROM members WHERE id = ?', mid);
      if (!row) return null;
      // v1.24 privacy: only name/generation are public for elders; full details need login (and top-level for PII)
      return isTop(ctx) ? memberOut(row, false) : { id: row.id, full_name: `${row.first_name} ${row.last_name}`, generation: row.generation, is_demo: Boolean(row.is_demo) };
    })
    .filter(Boolean);
  const related = all(
    `SELECT l.clan_a, l.clan_b, l.shared_members, l.note, CASE WHEN l.clan_a = ? THEN c2.name ELSE c1.name END AS name,
       CASE WHEN l.clan_a = ? THEN c2.id ELSE c1.id END AS id, CASE WHEN l.clan_a = ? THEN c2.surname ELSE c1.surname END AS surname
     FROM tribe_links l JOIN clans c1 ON c1.id = l.clan_a JOIN clans c2 ON c2.id = l.clan_b
     WHERE l.clan_a = ? OR l.clan_b = ? ORDER BY l.shared_members DESC`,
    id, id, id, id, id,
  );
  return {
    clan: { ...clan, verified: Boolean(clan.verified), origin_tags: originTags, martyrs, honors, residences, parent_clan_id: clan.parent_clan_id || null, ethnicity_id: clan.ethnicity_id || null },
    elders: elderRows,
    surname_changes: surnameChanges,
    origin_tags: originTags,
    martyrs,
    honors,
    residences,
    parent: parentClan || null,
    sub_tribes: subTribes,
    groups,
    ethnicity: ethnicity || null,
    related_tribes: related,
    village: { name: clan.village_name || clan.village, population: clan.village_population || 0, households: clan.village_households || 0 },
  };
});

route('PATCH', '/api/clans/:id/details', async (params, { req, ctx, ip }) => {
  const id = toInt(params.id);
  const clan = get('SELECT * FROM clans WHERE id = ?', id);
  if (!clan) throw notFound('طایفه پیدا نشد.');
  requirePerm(ctx, 'clans:write', id);
  const body = await readBody(req);
  const sets = [];
  const vals = [];
  if ('description' in body) { sets.push('description = ?'); vals.push(str(body.description, 4000)); }
  if ('elders' in body) {
    const list = Array.isArray(body.elders) ? [...new Set(body.elders.map(toInt).filter(Boolean))].slice(0, 12) : [];
    for (const mid of list) if (!get('SELECT id FROM members WHERE id = ? AND clan_id = ?', mid, id)) throw bad('یکی از بزرگان انتخابشده متعلق به این طایفه نیست.');
    sets.push('elders = ?'); vals.push(JSON.stringify(list));
  }
  if ('surname_changes' in body) {
    const list = Array.isArray(body.surname_changes) ? [...new Set(body.surname_changes.map((x) => str(x, 60)).filter(Boolean))].slice(0, 10) : [];
    sets.push('surname_changes = ?'); vals.push(JSON.stringify(list));
  }
  if ('village_id' in body && body.village_id) {
    const vid = toInt(body.village_id);
    if (!get('SELECT id FROM villages WHERE id = ?', vid)) throw bad('روستای انتخابشده معتبر نیست.');
    sets.push('village_id = ?'); vals.push(vid);
  }
  if ('origin_tags' in body) {
    const list = Array.isArray(body.origin_tags) ? [...new Set(body.origin_tags.map((x) => str(x, 50)).filter(Boolean))].slice(0, 20) : [];
    sets.push('origin_tags = ?'); vals.push(JSON.stringify(list));
  }
  if ('martyrs' in body) {
    const list = Array.isArray(body.martyrs) ? body.martyrs.slice(0, 100).map((x) => typeof x === 'string' ? { name: str(x, 120) } : { name: str(x.name, 120), year: str(x.year, 20), note: str(x.note, 300) }) : [];
    sets.push('martyrs = ?'); vals.push(JSON.stringify(list));
  }
  if ('honors' in body) {
    const list = Array.isArray(body.honors) ? body.honors.slice(0, 100).map((x) => typeof x === 'string' ? { title: str(x, 160) } : { title: str(x.title, 160), person: str(x.person, 120), year: str(x.year, 20), note: str(x.note, 300) }) : [];
    sets.push('honors = ?'); vals.push(JSON.stringify(list));
  }
  if ('residences' in body) {
    const list = Array.isArray(body.residences) ? body.residences.slice(0, 20).map((x) => ({ label: str(x.label, 160), country: str(x.country, 60) || 'ایران', type: str(x.type, 30) || 'سایر' })).filter((x) => x.label) : [];
    sets.push('residence_tags = ?'); vals.push(JSON.stringify(list));
  }
  if ('parent_clan_id' in body) {
    const pid = body.parent_clan_id ? toInt(body.parent_clan_id) : null;
    if (pid === id) throw bad('طایفه نمی‌تواند زیرطایفه‌ی خودش باشد.');
    if (pid && !get('SELECT id FROM clans WHERE id = ?', pid)) throw bad('طایفه‌ی اصلی معتبر نیست.');
    sets.push('parent_clan_id = ?'); vals.push(pid);
  }
  if ('ethnicity_id' in body) {
    const eid = body.ethnicity_id ? toInt(body.ethnicity_id) : null;
    if (eid && !get('SELECT id FROM ethnicities WHERE id = ?', eid)) throw bad('قومیت انتخاب‌شده معتبر نیست.');
    sets.push('ethnicity_id = ?'); vals.push(eid);
  }
  if ('groups' in body) {
    const list = Array.isArray(body.groups) ? body.groups.slice(0, 50) : [];
    for (const g of list) {
      if (!str(g.title, 120)) throw bad('عنوان هر گروه الزامی است.');
      const rid = toInt(g.root_member_id);
      if (rid && !get('SELECT id FROM members WHERE id = ? AND clan_id = ?', rid, id)) throw bad('فرد اصلی گروه باید از اعضای همین طایفه باشد.');
    }
    run('DELETE FROM clan_groups WHERE clan_id = ?', id);
    for (const g of list) run('INSERT INTO clan_groups (clan_id, title, root_member_id, note) VALUES (?, ?, ?, ?)', id, str(g.title, 120), toInt(g.root_member_id) || null, str(g.note, 300));
  }
  if (!sets.length) throw bad('دادههایی برای بهروزرسانی ارسال نشده است.');
  run(`UPDATE clans SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = ?`, ...vals, id);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'clan.update_details', entity: 'clan', entityId: id, detail: { fields: Object.keys(body) }, ip, clanId: id });
  return { ok: true };
});

route('POST', '/api/members/quick-add', async (_params, { req, ctx, ip }) => {
  requireTop(ctx);
  const body = await readBody(req);
  const clanId = toInt(body.clan_id);
  const linkTo = toInt(body.link_to);
  const linkType = str(body.link_type, 20) || 'child';
  if (!clanId || !get('SELECT id FROM clans WHERE id = ?', clanId)) throw bad('طایفه معتبر نیست.');
  const first = str(body.first_name, 80);
  const last = str(body.last_name, 80) || get('SELECT surname FROM clans WHERE id = ?', clanId).surname;
  if (!first) throw bad('نام عضو جدید الزامی است.');
  if (!['child', 'parent', 'spouse', 'sibling'].includes(linkType)) throw bad('نوع پیوند نامعتبر است.');
  if (!linkTo || !get('SELECT id FROM members WHERE id = ? AND clan_id = ?', linkTo, clanId)) throw bad('عضو پیونددهنده معتبر نیست.');
  const r = run(
    `INSERT INTO members (clan_id, code, first_name, last_name, gender, birth_date, generation, residence, residence_country, occupation, bio, privacy, status)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending')`,
    clanId,
    'pending-code',
    first,
    last,
    ['male', 'female'].includes(body.gender) ? body.gender : 'male',
    isDate(body.birth_date) && body.birth_date ? body.birth_date : null,
    clampInt(body.generation, 0, 20, 0),
    str(body.residence, 200) || null,
    str(body.residence_country, 60) || 'ایران',
    str(body.occupation, 120) || null,
    str(body.bio, 600) || null,
    ['public', 'members', 'private'].includes(body.privacy) ? body.privacy : 'public',
  );
  const mid = Number(r.lastInsertRowid);
  run('UPDATE members SET code = ? WHERE id = ?', memberCode(clanId, mid), mid);
  const parentOf = (id) => all("SELECT from_member FROM relations WHERE to_member = ? AND type = 'parent'", id).map((x) => x.from_member);
  if (linkType === 'child') run('INSERT OR IGNORE INTO relations (clan_id, from_member, to_member, type) VALUES (?, ?, ?, ?)', clanId, linkTo, mid, 'parent');
  else if (linkType === 'parent') run('INSERT OR IGNORE INTO relations (clan_id, from_member, to_member, type) VALUES (?, ?, ?, ?)', clanId, mid, linkTo, 'parent');
  else if (linkType === 'spouse') run('INSERT OR IGNORE INTO relations (clan_id, from_member, to_member, type) VALUES (?, ?, ?, ?)', clanId, linkTo, mid, 'spouse');
  else {
    for (const p of parentOf(linkTo).slice(0, 2)) run('INSERT OR IGNORE INTO relations (clan_id, from_member, to_member, type) VALUES (?, ?, ?, ?)', clanId, p, mid, 'parent');
  }
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'member.quick_add', entity: 'member', entityId: mid, detail: { clanId, link_to: linkTo, link_type: linkType, name: `${first} ${last}` }, ip, clanId });
  return { member: memberOut(get('SELECT * FROM members WHERE id = ?', mid), can(ctx, 'members:pii')) };
});

route('POST', '/api/contact-requests', async (_params, { req, ctx, ip }) => {
  requireAuth(ctx);
  const body = await readBody(req);
  const toMember = toInt(body.to_member);
  const target = get('SELECT id, clan_id, first_name, last_name FROM members WHERE id = ?', toMember);
  if (!target) throw notFound('عضو موردنظر پیدا نشد.');
  const r = run('INSERT INTO contact_requests (from_user, to_member, clan_id, message) VALUES (?, ?, ?, ?)', ctx.user.id, toMember, target.clan_id, str(body.message, 1000));
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'contact.request', entity: 'member', entityId: toMember, detail: { message: str(body.message, 100) }, ip, clanId: target.clan_id });
  return { ok: true, id: r.lastInsertRowid, target: `${target.first_name} ${target.last_name}` };
});

route('GET', '/api/places', async (_params, { url }) => {
  const q = str(url.searchParams.get('q'), 80);
  const type = str(url.searchParams.get('type'), 20);
  const limit = clampInt(url.searchParams.get('limit'), 1, 100, 30);
  const where = [];
  const args = [];
  if (q) { where.push('(name LIKE ? OR province LIKE ? OR country LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (['village', 'county', 'city', 'country'].includes(type)) { where.push('type = ?'); args.push(type); }
  const rows = all(
    `SELECT id, name, type, province, country FROM places ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY CASE type WHEN 'village' THEN 0 WHEN 'county' THEN 1 WHEN 'city' THEN 2 ELSE 3 END, name LIMIT ?`,
    ...args, limit,
  );
  return { items: rows.map((r) => ({ ...r, label: r.type === 'country' ? r.name : r.province ? `${r.name}، ${r.province}` : `${r.name}، ${r.country}` })) };
});

route('GET', '/api/ethnicities', async () => {
  const items = all(
    `SELECT e.*, (SELECT COUNT(*) FROM clans c WHERE c.ethnicity_id = e.id) AS clan_count,
       (SELECT COUNT(*) FROM members m JOIN clans c ON c.id = m.clan_id WHERE c.ethnicity_id = e.id AND m.status != 'archived') AS member_count
     FROM ethnicities e ORDER BY e.id`,
  );
  return { items };
});

route('POST', '/api/ethnicities', async (_params, { req, ctx, ip }) => {
  requireAuth(ctx);
  if (!ctx.isSuper) throw forbidden('افزودن قومیت جدید فقط توسط مدیر کل انجام می‌شود.');
  const body = await readBody(req);
  const name = str(body.name, 80);
  const key = (str(body.key, 40) || name).toLowerCase().replace(/[^a-z0-9-]/g, '-') || `eth-${Date.now()}`;
  const color = /^#[0-9a-fA-F]{6}$/.test(str(body.color, 10)) ? str(body.color, 10) : '#e8b56a';
  if (name.length < 2) throw bad('نام قومیت الزامی است.');
  if (get('SELECT id FROM ethnicities WHERE key = ? OR name = ?', key, name)) throw bad('این قومیت از قبل وجود دارد.');
  const r = run('INSERT INTO ethnicities (key, name, color, description) VALUES (?, ?, ?, ?)', key, name, color, str(body.description, 500));
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'ethnicity.create', entity: 'ethnicity', entityId: r.lastInsertRowid, detail: { name }, ip });
  return { ethnicity: get('SELECT * FROM ethnicities WHERE id = ?', r.lastInsertRowid) };
});

route('GET', '/api/clans/:id/export', async (params, { ctx }) => {
  requireTop(ctx);
  const id = toInt(params.id);
  const clan = get('SELECT * FROM clans WHERE id = ?', id);
  if (!clan) throw notFound('طایفه پیدا نشد.');
  const parse = (v, fb) => { try { const x = JSON.parse(v || 'null'); return x ?? fb; } catch { return fb; } };
  const members = all("SELECT * FROM members WHERE clan_id = ? AND status != 'archived' ORDER BY generation, id", id);
  const keyOf = new Map(members.map((m, i) => [m.id, `m${i + 1}`]));
  const rels = all('SELECT from_member, to_member, type FROM relations WHERE clan_id = ?', id).filter((r) => keyOf.has(r.from_member) && keyOf.has(r.to_member));
  return {
    format: 'nasab-tribe-v1',
    exported_at: new Date().toISOString(),
    clan: {
      name: clan.name, surname: clan.surname, village: clan.village, region: clan.region, description: clan.description,
      color: clan.color, verified: Boolean(clan.verified), parent_clan_id: clan.parent_clan_id || null, ethnicity_id: clan.ethnicity_id || null,
      origin_tags: parse(clan.origin_tags, []), martyrs: parse(clan.martyrs, []), honors: parse(clan.honors, []),
      surname_changes: parse(clan.surname_changes, []), residences: parse(clan.residence_tags, []),
      elders: parse(clan.elders, []).map((mid) => keyOf.get(mid)).filter(Boolean),
    },
    members: members.map((m) => ({
      key: keyOf.get(m.id), first_name: m.first_name, last_name: m.last_name, gender: m.gender, birth_date: m.birth_date, death_date: m.death_date,
      generation: m.generation, residence: m.residence, residence_country: m.residence_country || 'ایران', occupation: m.occupation, bio: m.bio,
      privacy: m.privacy, status: m.status,
    })),
    relations: rels.map((r) => ({ from: keyOf.get(r.from_member), to: keyOf.get(r.to_member), type: r.type })),
  };
});

route('POST', '/api/clans/import', async (_params, { req, ctx, ip }) => {
  requireTop(ctx);
  const body = await readBody(req);
  const c = body.clan || {};
  const name = str(c.name, 120);
  const surname = str(c.surname, 80);
  if (name.length < 3 || !surname) throw bad('نام و نام خانوادگی طایفه در فایل واردشده معتبر نیست.');
  if (!Array.isArray(body.members) || body.members.length === 0) throw bad('فایل واردشده عضوی ندارد.');
  if (get('SELECT id FROM clans WHERE name = ?', name)) throw bad('طایفه‌ای با این نام از قبل وجود دارد؛ برای جلوگیری از تکرار نام را تغییر دهید.');
  const village = str(c.village, 120) || 'بندپی';
  const parse = (v, fb) => { try { const x = JSON.parse(v || 'null'); return x ?? fb; } catch { return fb; } };
  const result = tx(() => {
    const r = run(
      `INSERT INTO clans (slug, name, surname, village, description, color, verified, parent_clan_id, ethnicity_id, origin_tags, martyrs, honors, surname_changes, residence_tags, elders)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, '[]')`,
      `clan-import-${Date.now()}`, name, surname, village, str(c.description, 4000), /^#[0-9a-fA-F]{6}$/.test(String(c.color || '')) ? c.color : '#e8b56a',
      c.parent_clan_id ? toInt(c.parent_clan_id) : null, c.ethnicity_id ? toInt(c.ethnicity_id) : null,
      JSON.stringify(Array.isArray(c.origin_tags) ? c.origin_tags : []), JSON.stringify(Array.isArray(c.martyrs) ? c.martyrs : []),
      JSON.stringify(Array.isArray(c.honors) ? c.honors : []), JSON.stringify(Array.isArray(c.surname_changes) ? c.surname_changes : []), JSON.stringify(Array.isArray(c.residences) ? c.residences : []),
    );
    const clanId = Number(r.lastInsertRowid);
    run('UPDATE clans SET slug = ? WHERE id = ?', `clan-${clanId}`, clanId);
    const keyToId = new Map();
    for (const m of body.members.slice(0, 2000)) {
      if (!str(m.first_name, 80)) continue;
      const mr = run(
        `INSERT INTO members (clan_id, first_name, last_name, gender, birth_date, death_date, generation, residence, residence_country, occupation, bio, privacy, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        clanId, str(m.first_name, 80), str(m.last_name, 80) || surname, ['male', 'female'].includes(m.gender) ? m.gender : 'male',
        isDate(m.birth_date) ? (m.birth_date || null) : null, isDate(m.death_date) ? (m.death_date || null) : null, clampInt(m.generation, 0, 20, 0),
        str(m.residence, 200) || null, str(m.residence_country, 60) || 'ایران', str(m.occupation, 120) || null, str(m.bio, 600) || null,
        ['public', 'members', 'private'].includes(m.privacy) ? m.privacy : 'public', ['verified', 'pending'].includes(m.status) ? m.status : 'verified',
      );
      const mid = Number(mr.lastInsertRowid);
      run('UPDATE members SET code = ? WHERE id = ?', memberCode(clanId, mid), mid);
      if (m.key) keyToId.set(String(m.key), mid);
    }
    for (const rel of (body.relations || []).slice(0, 5000)) {
      const from = keyToId.get(String(rel.from)) || toInt(rel.from);
      const to = keyToId.get(String(rel.to)) || toInt(rel.to);
      if (from && to && ['parent', 'spouse'].includes(rel.type)) run('INSERT OR IGNORE INTO relations (clan_id, from_member, to_member, type) VALUES (?, ?, ?, ?)', clanId, from, to, rel.type);
    }
    const elders = (Array.isArray(c.elders) ? c.elders : []).map((k) => keyToId.get(String(k))).filter(Boolean).slice(0, 12);
    if (elders.length) run('UPDATE clans SET elders = ? WHERE id = ?', JSON.stringify(elders), clanId);
    return { clanId, members: keyToId.size };
  });
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'clan.import', entity: 'clan', entityId: result.clanId, detail: { name, members: result.members }, ip, clanId: result.clanId });
  return { ok: true, clan_id: result.clanId, members: result.members };
});

/* --------------------------- v1.4: managers, changes, groups, profile requests, bulk IO --------------------------- */

route('GET', '/api/clans/:id/managers', async (params, { ctx }) => {
  requireAuth(ctx);
  const id = toInt(params.id);
  return { items: all('SELECT u.id, u.name FROM clan_managers cm JOIN users u ON u.id = cm.user_id WHERE cm.clan_id = ? GROUP BY u.id ORDER BY u.name', id) };
});

route('PUT', '/api/clans/:id/managers', async (params, { req, ctx, ip }) => {
  requireTop(ctx);
  const id = toInt(params.id);
  if (!get('SELECT id FROM clans WHERE id = ?', id)) throw notFound('طایفه پیدا نشد.');
  const body = await readBody(req);
  const ids = Array.isArray(body.user_ids) ? [...new Set(body.user_ids.map(toInt).filter(Boolean))].slice(0, 20) : [];
  for (const uid of ids) if (!get('SELECT id FROM users WHERE id = ?', uid)) throw bad('یکی از کاربران انتخاب‌شده معتبر نیست.');
  tx(() => {
    run('DELETE FROM clan_managers WHERE clan_id = ?', id);
    for (const uid of ids) run('INSERT OR IGNORE INTO clan_managers (clan_id, user_id) VALUES (?, ?)', id, uid);
  });
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'clan.managers_update', entity: 'clan', entityId: id, detail: { user_ids: ids }, ip, clanId: id });
  return { ok: true, items: all('SELECT u.id, u.name, u.email FROM clan_managers cm JOIN users u ON u.id = cm.user_id WHERE cm.clan_id = ? ORDER BY u.name', id) };
});

route('GET', '/api/changes', async (_params, { url, ctx }) => {
  requireTop(ctx);
  const page = clampInt(url.searchParams.get('page'), 1, 100000, 1);
  const limit = clampInt(url.searchParams.get('limit'), 1, 100, 30);
  const userId = toInt(url.searchParams.get('user_id'));
  const clanId = toInt(url.searchParams.get('clan_id'));
  const action = str(url.searchParams.get('action'), 40);
  const q = str(url.searchParams.get('q'), 80);
  const where = [];
  const args = [];
  if (!ctx.isSuper) {
    const ids = [...ctx.clanIds];
    if (ids.length) { where.push(`(clan_id IN (${ids.map(() => '?').join(',')}) OR user_id = ?)`); args.push(...ids, ctx.user.id); }
    else { where.push('user_id = ?'); args.push(ctx.user.id); }
  }
  if (userId) { where.push('user_id = ?'); args.push(userId); }
  if (clanId) { where.push('clan_id = ?'); args.push(clanId); }
  if (action) { where.push('action LIKE ?'); args.push(`${action}%`); }
  if (q) { where.push('(actor LIKE ? OR action LIKE ? OR detail LIKE ? OR entity LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`); }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = get(`SELECT COUNT(*) AS c FROM audit_logs ${whereSql}`, ...args).c;
  const items = all(`SELECT a.*, u.name AS user_name, c.name AS clan_name FROM audit_logs a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN clans c ON c.id = a.clan_id ${whereSql.replace(/clan_id/g, 'a.clan_id').replace(/user_id/g, 'a.user_id').replace(/actor/g, 'a.actor').replace(/action/g, 'a.action').replace(/detail/g, 'a.detail').replace(/entity/g, 'a.entity')} ORDER BY a.id DESC LIMIT ? OFFSET ?`, ...args, limit, (page - 1) * limit);
  return { items, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } };
});

route('GET', '/api/export/all', async (_params, { ctx }) => {
  requireTop(ctx);
  if (!ctx.isSuper) throw forbidden('خروجی کلی مجموعه فقط توسط مدیر کل امکان‌پذیر است.');
  const parse = (v, fb) => { try { const x = JSON.parse(v || 'null'); return x ?? fb; } catch { return fb; } };
  const clans = all('SELECT * FROM clans ORDER BY id');
  const tribes = clans.map((clan) => {
    const members = all("SELECT * FROM members WHERE clan_id = ? AND status != 'archived' ORDER BY generation, id", clan.id);
    const keyOf = new Map(members.map((m, i) => [m.id, `m${i + 1}`]));
    const rels = all('SELECT from_member, to_member, type FROM relations WHERE clan_id = ?', clan.id).filter((r) => keyOf.has(r.from_member) && keyOf.has(r.to_member));
    return {
      format: 'nasab-tribe-v1',
      clan: {
        name: clan.name, surname: clan.surname, village: clan.village, description: clan.description, color: clan.color,
        parent_clan_id: clan.parent_clan_id || null, ethnicity_id: clan.ethnicity_id || null, origin_tags: parse(clan.origin_tags, []),
        martyrs: parse(clan.martyrs, []), honors: parse(clan.honors, []), surname_changes: parse(clan.surname_changes, []), residences: parse(clan.residence_tags, []),
        elders: parse(clan.elders, []).map((mid) => keyOf.get(mid)).filter(Boolean),
      },
      members: members.map((m) => ({
        key: keyOf.get(m.id), first_name: m.first_name, last_name: m.last_name, gender: m.gender, birth_date: m.birth_date, death_date: m.death_date,
        generation: m.generation, residence: m.residence, residence_country: m.residence_country || 'ایران', occupation: m.occupation, bio: m.bio, privacy: m.privacy, status: m.status,
      })),
      relations: rels.map((r) => ({ from: keyOf.get(r.from_member), to: keyOf.get(r.to_member), type: r.type })),
    };
  });
  return { format: 'nasab-all-v1', exported_at: new Date().toISOString(), tribes };
});

route('POST', '/api/import/all', async (_params, { req, ctx, ip }) => {
  requireTop(ctx);
  if (!ctx.isSuper) throw forbidden('ورود کلی داده فقط توسط مدیر کل امکان‌پذیر است.');
  const body = await readBody(req);
  const bundles = Array.isArray(body) ? body : Array.isArray(body.tribes) ? body.tribes : [];
  if (!bundles.length) throw bad('فایل واردشده شامل هیچ طایفه‌ای نیست.');
  let imported = 0;
  let membersCount = 0;
  for (const b of bundles.slice(0, 500)) {
    const c = b.clan || {};
    const name = str(c.name, 120);
    const surname = str(c.surname, 80);
    if (name.length < 3 || !surname) continue;
    let existing = get('SELECT id FROM clans WHERE name = ?', name);
    const isNew = !existing;
    let clanId;
    if (isNew) {
      const r = run(
        `INSERT INTO clans (slug, name, surname, village, description, color, verified, parent_clan_id, ethnicity_id, origin_tags, martyrs, honors, surname_changes, residence_tags, elders)
         VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, '[]')`,
        `clan-import-${Date.now()}-${imported}`, name, surname, str(c.village, 120) || 'بندپی',
        str(c.description, 4000), /^#[0-9a-fA-F]{6}$/.test(String(c.color || '')) ? c.color : '#e8b56a', c.parent_clan_id ? toInt(c.parent_clan_id) : null,
        c.ethnicity_id ? toInt(c.ethnicity_id) : null, JSON.stringify(Array.isArray(c.origin_tags) ? c.origin_tags : []), JSON.stringify(Array.isArray(c.martyrs) ? c.martyrs : []),
        JSON.stringify(Array.isArray(c.honors) ? c.honors : []), JSON.stringify(Array.isArray(c.surname_changes) ? c.surname_changes : []), JSON.stringify(Array.isArray(c.residences) ? c.residences : []),
      );
      clanId = Number(r.lastInsertRowid);
      run('UPDATE clans SET slug = ? WHERE id = ?', `clan-${clanId}`, clanId);
    } else clanId = existing.id;
    const keyToId = new Map();
    for (const m of (b.members || []).slice(0, 2000)) {
      if (!str(m.first_name, 80)) continue;
      const mr = run(
        `INSERT INTO members (clan_id, first_name, last_name, gender, birth_date, death_date, generation, residence, residence_country, occupation, bio, privacy, status)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        clanId, str(m.first_name, 80), str(m.last_name, 80) || surname, ['male', 'female'].includes(m.gender) ? m.gender : 'male',
        isDate(m.birth_date) ? (m.birth_date || null) : null, isDate(m.death_date) ? (m.death_date || null) : null, clampInt(m.generation, 0, 20, 0),
        str(m.residence, 200) || null, str(m.residence_country, 60) || 'ایران', str(m.occupation, 120) || null, str(m.bio, 600) || null,
        ['public', 'members', 'private'].includes(m.privacy) ? m.privacy : 'public', ['verified', 'pending'].includes(m.status) ? m.status : 'verified',
      );
      const mid = Number(mr.lastInsertRowid);
      run('UPDATE members SET code = ? WHERE id = ?', memberCode(clanId, mid), mid);
      if (m.key) keyToId.set(String(m.key), mid);
      membersCount++;
    }
    for (const rel of (b.relations || []).slice(0, 5000)) {
      const from = keyToId.get(String(rel.from)) || toInt(rel.from);
      const to = keyToId.get(String(rel.to)) || toInt(rel.to);
      if (from && to && ['parent', 'spouse'].includes(rel.type)) run('INSERT OR IGNORE INTO relations (clan_id, from_member, to_member, type) VALUES (?, ?, ?, ?)', clanId, from, to, rel.type);
    }
    imported++;
  }
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'data.import_all', entity: 'dataset', detail: { tribes: imported, members: membersCount }, ip });
  return { ok: true, tribes: imported, members: membersCount };
});

route('POST', '/api/members/:id/edit-request', async (params, { req, ip }) => {
  const id = toInt(params.id);
  const m = get('SELECT * FROM members WHERE id = ?', id);
  if (!m) throw notFound('عضو پیدا نشد.');
  const body = await readBody(req);
  const code = str(body.code, 40).toUpperCase();
  if (!code || code !== (m.code || '').toUpperCase()) throw forbidden('کد شناسه‌ی عضو برای ویرایش کارت مطابقت ندارد.');
  const action = ['update', 'hide', 'delete'].includes(body.action) ? body.action : 'update';
  const changes = {};
  for (const k of ['residence', 'residence_country', 'occupation', 'bio', 'privacy', 'first_name', 'last_name']) {
    if (k in body && body[k] !== undefined) changes[k] = str(body[k], k === 'bio' ? 600 : 120);
  }
  if (action === 'update' && changes.privacy && !['public', 'members', 'private'].includes(changes.privacy)) throw bad('سطح حریم خصوصی نامعتبر است.');
  const r = run('INSERT INTO profile_edit_requests (member_id, clan_id, changes, action, status) VALUES (?, ?, ?, ?, ?)', id, m.clan_id, JSON.stringify(changes), action, 'pending');
  audit({ userId: null, actor: code, action: 'profile.request', entity: 'member', entityId: id, detail: { action, fields: Object.keys(changes) }, ip, clanId: m.clan_id });
  return { ok: true, id: r.lastInsertRowid, message: 'درخواست ویرایش ثبت شد و پس از تأیید مسئول طایفه/مدیر کل اعمال می‌شود.' };
});

route('GET', '/api/profile-requests', async (_params, { url, ctx }) => {
  requireTop(ctx);
  const status = str(url.searchParams.get('status'), 12) || 'pending';
  const where = ["r.status = ?"];
  const args = [status];
  if (!ctx.isSuper) {
    const ids = [...ctx.clanIds];
    if (!ids.length) return { items: [] };
    where.push(`r.clan_id IN (${ids.map(() => '?').join(',')})`);
    args.push(...ids);
  }
  const items = all(`SELECT r.*, m.first_name || ' ' || m.last_name AS member_name, m.code AS member_code, c.name AS clan_name FROM profile_edit_requests r JOIN members m ON m.id = r.member_id LEFT JOIN clans c ON c.id = r.clan_id WHERE ${where.join(' AND ')} ORDER BY r.id DESC LIMIT 100`, ...args)
    .map((r) => ({ ...r, changes: (() => { try { return JSON.parse(r.changes || '{}'); } catch { return {}; } })() }));
  return { items };
});

route('POST', '/api/profile-requests/:id/:decision', async (params, { ctx, ip }) => {
  requireTop(ctx);
  const id = toInt(params.id);
  const decision = params.decision;
  if (!['approve', 'reject'].includes(decision)) throw bad('تصمیم نامعتبر است.');
  const r = get('SELECT * FROM profile_edit_requests WHERE id = ?', id);
  if (!r) throw notFound('درخواست پیدا نشد.');
  if (r.status !== 'pending') throw bad('این درخواست قبلاً بررسی شده است.');
  if (decision === 'reject') {
    run("UPDATE profile_edit_requests SET status = 'rejected', reviewer_id = ?, reviewed_at = datetime('now') WHERE id = ?", ctx.user.id, id);
    audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'profile.reject', entity: 'member', entityId: r.member_id, detail: { request: id }, ip, clanId: r.clan_id });
    return { ok: true, status: 'rejected' };
  }
  const changes = (() => { try { return JSON.parse(r.changes || '{}'); } catch { return {}; } })();
  if (r.action === 'hide') run("UPDATE members SET privacy = 'private', updated_at = datetime('now') WHERE id = ?", r.member_id);
  else if (r.action === 'delete') run("UPDATE members SET status = 'archived', updated_at = datetime('now') WHERE id = ?", r.member_id);
  else {
    const allowed = ['residence', 'residence_country', 'occupation', 'bio', 'privacy', 'first_name', 'last_name'];
    const keys = Object.keys(changes).filter((k) => allowed.includes(k));
    if (keys.length) run(`UPDATE members SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE id = ?`, ...keys.map((k) => changes[k]), r.member_id);
  }
  run("UPDATE profile_edit_requests SET status = 'approved', reviewer_id = ?, reviewed_at = datetime('now') WHERE id = ?", ctx.user.id, id);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'profile.approve', entity: 'member', entityId: r.member_id, detail: { request: id, action: r.action }, ip, clanId: r.clan_id });
  return { ok: true, status: 'approved' };
});

/* --------------------------- v1.6: village governance & announcements --------------------------- */

function villageOfficials(villageId) {
  return all('SELECT id, role, name, phone, email, bio, user_id FROM village_officials WHERE village_id = ? ORDER BY CASE role WHEN \'dehyar\' THEN 0 WHEN \'council_chair\' THEN 1 ELSE 2 END, id', villageId);
}
function canManageVillage(ctx, villageId) {
  if (!ctx) return false;
  if (ctx.isSuper) return true;
  return Boolean(get('SELECT 1 AS ok FROM village_managers WHERE village_id = ? AND user_id = ?', villageId, ctx.user.id));
}
function villageDetail(id) {
  const v = get('SELECT * FROM villages WHERE id = ?', id);
  if (!v) return null;
  const officials = villageOfficials(id);
  const managers = all('SELECT u.id, u.name, u.email, vm.role FROM village_managers vm JOIN users u ON u.id = vm.user_id WHERE vm.village_id = ? ORDER BY u.name', id);
  const announcements = all('SELECT a.*, u.name AS author_name FROM village_announcements a LEFT JOIN users u ON u.id = a.created_by WHERE a.village_id = ? ORDER BY a.id DESC LIMIT 30', id);
  const tribes = all(
    `SELECT c.id, c.name, c.surname, c.color, (SELECT COUNT(*) FROM members m WHERE m.clan_id = c.id AND m.status != 'archived') AS member_count
     FROM clans c WHERE c.village_id = ? OR c.village = ? ORDER BY c.id`,
    id, v.name,
  );
  return {
    village: { ...v },
    officials,
    dehyar: officials.find((o) => o.role === 'dehyar') || null,
    council_chair: officials.find((o) => o.role === 'council_chair') || null,
    council_members: officials.filter((o) => o.role === 'council_member'),
    managers,
    announcements,
    tribes,
  };
}

route('POST', '/api/villages', async (_params, { req, ctx, ip }) => {
  requireAuth(ctx);
  if (!ctx.isSuper && !can(ctx, 'clans:write')) throw forbidden('ایجاد مکان جدید فقط توسط مدیر کل یا مدیر طایفه امکان‌پذیر است.');
  const body = await readBody(req);
  const name = str(body.name, 120);
  const type = str(body.type, 30) || 'روستا';
  const TYPES = ['استان', 'شهرستان', 'بخش', 'شهر', 'روستا', 'خارج از ایران', 'شخصی'];
  if (!name) throw bad('نام مکان الزامی است.');
  if (!TYPES.includes(type)) throw bad('نوع مکان نامعتبر است.');
  const parentId = body.parent_id ? toInt(body.parent_id) : null;
  if (parentId && !get('SELECT id FROM villages WHERE id = ?', parentId)) throw bad('مکان والد معتبر نیست.');
  if (get('SELECT id FROM villages WHERE name = ? AND type = ? AND IFNULL(parent_id, 0) = IFNULL(?, 0)', name, type, parentId)) throw bad('مکانی با این نام و نوع در همین محدوده از قبل وجود دارد.');
  const r = run('INSERT INTO villages (name, region, population, households, description, contact_phone, contact_email, website, type, parent_id, province) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', name, '', Math.max(0, toInt(body.population, 0) || 0), Math.max(0, toInt(body.households, 0) || 0), str(body.description, 2000), str(body.contact_phone, 100), str(body.contact_email, 120), str(body.website, 200), type, parentId, str(body.province, 80) || 'مازندران');
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'village.create', entity: 'village', entityId: r.lastInsertRowid, detail: { name, type, parentId }, ip });
  return { ok: true, id: r.lastInsertRowid, village: get('SELECT * FROM villages WHERE id = ?', r.lastInsertRowid) };
});

route('GET', '/api/villages/:id', async (params, { ctx }) => {
  const id = toInt(params.id);
  const d = villageDetail(id);
  if (!d) throw notFound('روستا پیدا نشد.');
  if (!isTop(ctx)) {
    // v1.24 privacy: officials' phone/email are personal data → name only for non-top users
    const nameOnly = (o) => (o ? { role: o.role, name: o.name } : null);
    d.officials = d.officials.map(nameOnly);
    d.dehyar = nameOnly(d.dehyar);
    d.council_chair = nameOnly(d.council_chair);
    d.council_members = d.council_members.map(nameOnly);
    if (Array.isArray(d.managers)) d.managers = d.managers.map((m) => ({ id: m.id, name: m.name }));
  }
  return { ...d, can_manage: canManageVillage(ctx, id) };
});

route('PATCH', '/api/villages/:id', async (params, { req, ctx, ip }) => {
  requireAuth(ctx);
  const id = toInt(params.id);
  const v = get('SELECT * FROM villages WHERE id = ?', id);
  if (!v) throw notFound('روستا پیدا نشد.');
  if (!canManageVillage(ctx, id)) throw forbidden('ویرایش روستا فقط توسط دهیار/شورای انتخابی یا مدیر کل امکان‌پذیر است.');
  const body = await readBody(req);
  const sets = [];
  const vals = [];
  if ('name' in body) { const nm = str(body.name, 120); if (!nm) throw bad('نام مکان الزامی است.'); sets.push('name = ?'); vals.push(nm); }
  if ('type' in body) { const tp = str(body.type, 30); if (!['استان','شهرستان','بخش','شهر','روستا','خارج از ایران','شخصی'].includes(tp)) throw bad('نوع مکان نامعتبر است.'); sets.push('type = ?'); vals.push(tp); }
  if ('parent_id' in body) {
    const pid = body.parent_id ? toInt(body.parent_id) : null;
    if (pid === id) throw bad('مکان نمی‌تواند والد خودش باشد.');
    if (pid) {
      if (!get('SELECT id FROM villages WHERE id = ?', pid)) throw bad('مکان والد معتبر نیست.');
      let cur = pid; let guard = 0;
      while (cur && guard++ < 50) {
        if (cur === id) throw bad('این والد زیرمجموعه‌ی همین مکان است؛ چرخه در سلسله‌مراتب مجاز نیست.');
        const up = get('SELECT parent_id FROM villages WHERE id = ?', cur);
        cur = up ? up.parent_id : null;
      }
    }
    sets.push('parent_id = ?'); vals.push(pid);
  }
  if ('province' in body) { sets.push('province = ?'); vals.push(str(body.province, 80) || 'مازندران'); }
  if ('population' in body) { sets.push('population = ?'); vals.push(Math.max(0, toInt(body.population, 0) || 0)); }
  if ('households' in body) { sets.push('households = ?'); vals.push(Math.max(0, toInt(body.households, 0) || 0)); }
  if ('description' in body) { sets.push('description = ?'); vals.push(str(body.description, 2000)); }
  for (const k of ['contact_phone', 'contact_email', 'website']) {
    if (k in body) { sets.push(`${k} = ?`); vals.push(str(body[k], 200)); }
  }
  if (sets.length) {
    const newName = 'name' in body ? str(body.name, 120) : v.name;
    const newType = 'type' in body ? str(body.type, 30) : (v.type || 'روستا');
    const newParent = 'parent_id' in body ? (body.parent_id ? toInt(body.parent_id) : null) : (v.parent_id ?? null);
    if (get('SELECT id FROM villages WHERE name = ? AND type = ? AND IFNULL(parent_id, 0) = IFNULL(?, 0) AND id != ?', newName, newType, newParent, id)) throw bad('مکانی با این نام و نوع در همین محدوده از قبل وجود دارد.');
    run(`UPDATE villages SET ${sets.join(', ')} WHERE id = ?`, ...vals, id);
  }
  if (Array.isArray(body.officials)) {
    tx(() => {
      run('DELETE FROM village_officials WHERE village_id = ?', id);
      for (const o of body.officials.slice(0, 30)) {
        const role = ['dehyar', 'council_chair', 'council_member'].includes(o.role) ? o.role : 'council_member';
        const name = str(o.name, 120);
        if (!name) continue;
        run('INSERT INTO village_officials (village_id, role, name, phone, email, bio, user_id) VALUES (?, ?, ?, ?, ?, ?, ?)', id, role, name, str(o.phone, 40), str(o.email, 120), str(o.bio, 300), toInt(o.user_id) || null);
      }
    });
  }
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'village.update', entity: 'village', entityId: id, detail: { fields: Object.keys(body) }, ip });
  return { ok: true, ...villageDetail(id), can_manage: true };
});

route('PUT', '/api/villages/:id/managers', async (params, { req, ctx, ip }) => {
  requireTop(ctx, 'انتخاب دهیار/شورا برای دسترسی ویرایش فقط توسط مدیر کل و سازنده انجام می‌شود.');
  const id = toInt(params.id);
  if (!get('SELECT id FROM villages WHERE id = ?', id)) throw notFound('روستا پیدا نشد.');
  const body = await readBody(req);
  const ids = Array.isArray(body.user_ids) ? [...new Set(body.user_ids.map(toInt).filter(Boolean))].slice(0, 20) : [];
  for (const uid of ids) if (!get('SELECT id FROM users WHERE id = ?', uid)) throw bad('کاربر انتخاب‌شده معتبر نیست.');
  tx(() => {
    run('DELETE FROM village_managers WHERE village_id = ?', id);
    for (const uid of ids) run("INSERT OR IGNORE INTO village_managers (village_id, user_id, role) VALUES (?, ?, 'village_manager')", id, uid);
  });
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'village.managers_update', entity: 'village', entityId: id, detail: { user_ids: ids }, ip });
  return { ok: true, managers: all('SELECT u.id, u.name, u.email FROM village_managers vm JOIN users u ON u.id = vm.user_id WHERE vm.village_id = ?', id) };
});

route('GET', '/api/villages/:id/announcements', async (params) => {
  const id = toInt(params.id);
  return { items: all('SELECT a.*, u.name AS author_name FROM village_announcements a LEFT JOIN users u ON u.id = a.created_by WHERE a.village_id = ? ORDER BY a.id DESC LIMIT 50', id) };
});

route('POST', '/api/villages/:id/announcements', async (params, { req, ctx, ip }) => {
  requireAuth(ctx);
  const id = toInt(params.id);
  if (!get('SELECT id FROM villages WHERE id = ?', id)) throw notFound('روستا پیدا نشد.');
  if (!canManageVillage(ctx, id)) throw forbidden('ارسال اطلاعیه فقط توسط دهیار/شورای انتخابی یا مدیر کل امکان‌پذیر است.');
  const body = await readBody(req);
  const title = str(body.title, 180);
  const bodyText = str(body.body, 3000);
  if (title.length < 3 || bodyText.length < 5) throw bad('عنوان و متن اطلاعیه الزامی است.');
  const priority = ['normal', 'important', 'urgent'].includes(body.priority) ? body.priority : 'normal';
  const r = run('INSERT INTO village_announcements (village_id, title, body, priority, created_by) VALUES (?, ?, ?, ?, ?)', id, title, bodyText, priority, ctx.user.id);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'village.announcement', entity: 'village', entityId: id, detail: { title }, ip });
  return { ok: true, id: r.lastInsertRowid };
});

/* --------------------------- v1.7: member detail, advanced search, relation manager --------------------------- */

function isMinorMember(m) {
  if (!m || !m.birth_date) return false;
  const d = new Date(`${m.birth_date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return false;
  const now = new Date();
  let age = now.getUTCFullYear() - d.getUTCFullYear();
  const md = now.getUTCMonth() - d.getUTCMonth();
  if (md < 0 || (md === 0 && now.getUTCDate() < d.getUTCDate())) age--;
  return age < 18;
}

function memberRelationsList(id, full = false) {
  const rows = all(
    `SELECT r.id, r.type, r.from_member, r.to_member FROM relations r WHERE r.from_member = ? OR r.to_member = ? ORDER BY r.id`,
    id, id,
  );
  const out = [];
  for (const r of rows) {
    const otherId = r.from_member === id ? r.to_member : r.from_member;
    const o = get('SELECT id, first_name, last_name, gender, birth_date, death_date, generation, code, occupation, residence, privacy, status FROM members WHERE id = ?', otherId);
    if (!o) continue;
    // v1.24 privacy: for non-staff viewers, hide relatives who are not public verified adults, and never expose their detailed fields
    if (!full && (o.status !== 'verified' || o.privacy !== 'public' || isMinorMember(o))) continue;
    let label = 'خویشاوند';
    if (r.type === 'spouse') label = 'همسر';
    else if (r.type === 'parent') {
      if (r.to_member === id) label = o.gender === 'female' ? 'مادر' : 'پدر';
      else label = o.gender === 'female' ? 'دختر' : 'پسر';
    }
    out.push({
      id: r.id,
      type: r.type,
      direction: r.from_member === id ? 'out' : 'in',
      label,
      member: full
        ? { id: o.id, full_name: `${o.first_name} ${o.last_name}`, first_name: o.first_name, last_name: o.last_name, gender: o.gender, birth_date: o.birth_date, death_date: o.death_date, generation: o.generation, code: o.code, occupation: o.occupation, residence: o.residence, privacy: o.privacy, status: o.status }
        : { id: o.id, full_name: `${o.first_name} ${o.last_name}`, gender: o.gender, generation: o.generation },
    });
  }
  return out;
}

route('GET', '/api/members/:id', async (params, { ctx, ip, req }) => {
  // v1.24 privacy: viewing a person's details requires a logged-in session and is logged
  requireAuth(ctx);
  const id = toInt(params.id);
  const m = get('SELECT * FROM members WHERE id = ?', id);
  if (!m) throw notFound('عضو پیدا نشد.');
  const staff = staffCanSeeClan(ctx, m.clan_id);
  if (!staff && (m.status !== 'verified' || m.privacy !== 'public' || isMinorMember(m))) throw notFound('عضو پیدا نشد.');
  logMemberView(ctx, id, 'detail', ip, String((req && req.headers && req.headers['user-agent']) || ''));
  return {
    member: memberOut(m, isTop(ctx), isTop(ctx)),
    clan: get('SELECT id, name, surname, village, color, is_demo FROM clans WHERE id = ?', m.clan_id),
    relations: memberRelationsList(id, staff),
    can_edit: isTop(ctx),
  };
});

route('GET', '/api/search/people/advanced', async (_params, { url, ctx }) => {
  requireAuth(ctx);
  const first = str(url.searchParams.get('first_name'), 60);
  const last = str(url.searchParams.get('last_name'), 60);
  const father = str(url.searchParams.get('father_name'), 60);
  const q = str(url.searchParams.get('q'), 80);
  const clanId = toInt(url.searchParams.get('clan_id'));
  const tribe = str(url.searchParams.get('tribe'), 80);
  const limit = clampInt(url.searchParams.get('limit'), 1, 50, 20);
  // v1.24 privacy: personal details require staff access scoped to the clan (or top levels); plain members are limited
  const staff = Boolean(ctx && can(ctx, 'members:read') && (ctx.isSuper || ctx.clanIds.size > 0));
  const where = ["m.status != 'archived'"];
  const args = [];
  if (!staff) {
    where.push("m.status = 'verified'", "m.privacy = 'public'", "(m.birth_date IS NULL OR m.birth_date = '' OR m.birth_date <= date('now','-18 years'))");
  } else if (!ctx.isSuper && ctx.clanIds.size > 0 && !clanId) {
    const ids = [...ctx.clanIds];
    where.push(`m.clan_id IN (${ids.map(() => '?').join(',')})`);
    args.push(...ids);
  }
  if (clanId) { where.push('m.clan_id = ?'); args.push(clanId); }
  if (tribe) { where.push('(c.name LIKE ? OR c.surname LIKE ?)'); args.push(`%${tribe}%`, `%${tribe}%`); }
  if (first) { where.push('m.first_name LIKE ?'); args.push(`%${first}%`); }
  if (last) { where.push('m.last_name LIKE ?'); args.push(`%${last}%`); }
  if (q) { where.push('(m.first_name LIKE ? OR m.last_name LIKE ? OR m.code LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (father) {
    where.push("EXISTS (SELECT 1 FROM relations r JOIN members p ON p.id = r.from_member WHERE r.to_member = m.id AND r.type = 'parent' AND (p.first_name LIKE ? OR p.last_name LIKE ? OR (p.first_name || ' ' || p.last_name) LIKE ?))");
    args.push(`%${father}%`, `%${father}%`, `%${father}%`);
  }
  const rows = all(
    `SELECT m.id, m.clan_id, m.first_name, m.last_name, m.gender, m.birth_date, m.death_date, m.generation, m.occupation, m.residence, m.residence_country, m.code, m.privacy, m.status, m.is_demo,
       c.name AS clan_name,
       (SELECT p.first_name || ' ' || p.last_name FROM relations r JOIN members p ON p.id = r.from_member WHERE r.to_member = m.id AND r.type = 'parent' LIMIT 1) AS father_name
     FROM members m JOIN clans c ON c.id = m.clan_id WHERE ${where.join(' AND ')}
     ORDER BY m.clan_id, m.generation, m.id LIMIT ?`,
    ...args, limit,
  );
  // v1.24 privacy: members only get basic public identity; personal details (birth date, residence, code, father name) are for staff
  if (!staff) {
    return { items: rows.map((r) => ({ id: r.id, clan_id: r.clan_id, full_name: `${r.first_name} ${r.last_name}`, generation: r.generation, clan_name: r.clan_name, is_demo: Boolean(r.is_demo) })), limited: true };
  }
  return { items: rows.map((r) => ({ ...r, full_name: `${r.first_name} ${r.last_name}`, is_demo: Boolean(r.is_demo) })), limited: false };
});

route('POST', '/api/members/:id/relations', async (params, { req, ctx, ip }) => {
  requireTop(ctx);
  const id = toInt(params.id);
  const m = get('SELECT * FROM members WHERE id = ?', id);
  if (!m) throw notFound('عضو پیدا نشد.');
  const body = await readBody(req);
  const relType = str(body.rel_type, 20);
  if (!['spouse', 'child', 'parent', 'sibling', 'son_in_law'].includes(relType)) throw bad('نوع ارتباط نامعتبر است.');
  const clanId = m.clan_id;

  // resolve or create the target member
  let target = null;
  if (body.target_id) {
    target = get('SELECT * FROM members WHERE id = ?', toInt(body.target_id));
    if (!target) throw notFound('عضو انتخاب‌شده پیدا نشد.');
    if (target.clan_id !== clanId) throw bad('فقط اعضای همین طایفه قابل اتصال هستند.');
    if (target.id === m.id) throw bad('نمی‌توانید عضو را به خودش متصل کنید.');
  } else if (body.new_member && typeof body.new_member === 'object') {
    const nm = body.new_member;
    const first = str(nm.first_name, 80);
    if (!first) throw bad('نام عضو جدید الزامی است.');
    const last = str(nm.last_name, 80) || m.last_name;
    const gender = ['male', 'female'].includes(nm.gender) ? nm.gender : relType === 'son_in_law' ? 'male' : 'male';
    let gen = clampInt(nm.generation, 0, 20, m.generation);
    if (relType === 'child') gen = Math.min(20, m.generation + 1);
    if (relType === 'parent') gen = Math.max(0, m.generation - 1);
    if (relType === 'son_in_law' && body.daughter_id) {
      const d = get('SELECT generation FROM members WHERE id = ?', toInt(body.daughter_id));
      if (d) gen = d.generation;
    }
    const birth = isDate(nm.birth_date) && nm.birth_date ? nm.birth_date : null;
    const death = isDate(nm.death_date) && nm.death_date ? nm.death_date : null;
    const r = run(
      `INSERT INTO members (clan_id, code, first_name, last_name, gender, birth_date, death_date, generation, residence, residence_country, occupation, bio, privacy, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      clanId, 'pending-code', first, last, gender, birth, death, gen,
      str(nm.residence, 200) || null, str(nm.residence_country, 60) || 'ایران', str(nm.occupation, 120) || null, str(nm.bio, 600) || null,
      ['public', 'members', 'private'].includes(nm.privacy) ? nm.privacy : 'public', can(ctx, 'members:verify') ? 'verified' : 'pending',
    );
    const mid = Number(r.lastInsertRowid);
    run('UPDATE members SET code = ? WHERE id = ?', memberCode(clanId, mid), mid);
    target = get('SELECT * FROM members WHERE id = ?', mid);
  } else {
    throw bad('عضو مقصد را انتخاب کنید یا اطلاعات عضو جدید را وارد کنید.');
  }

  let relationId = null;
  const addRel = (from, to, type) => {
    run('INSERT OR IGNORE INTO relations (clan_id, from_member, to_member, type) VALUES (?, ?, ?, ?)', clanId, from, to, type);
    const row = get('SELECT id FROM relations WHERE clan_id = ? AND from_member = ? AND to_member = ? AND type = ?', clanId, from, to, type);
    if (row) relationId = row.id;
  };

  // v1.8: automatic relationship propagation for dependent family members
  let autoCreated = 0;
  const spousesOf = (mid) => all("SELECT CASE WHEN from_member = ? THEN to_member ELSE from_member END AS id FROM relations WHERE type = 'spouse' AND (from_member = ? OR to_member = ?)", mid, mid, mid).map((r) => r.id);
  const childrenOf = (mid) => all("SELECT to_member AS id FROM relations WHERE type = 'parent' AND from_member = ?", mid).map((r) => r.id);
  const addAuto = (from, to, type) => {
    if (!from || !to || from === to) return;
    if (!get('SELECT id FROM relations WHERE from_member = ? AND to_member = ? AND type = ?', from, to, type)) {
      run('INSERT OR IGNORE INTO relations (clan_id, from_member, to_member, type) VALUES (?, ?, ?, ?)', clanId, from, to, type);
      autoCreated++;
    }
  };

  if (relType === 'spouse') {
    const mHadSpouse = spousesOf(m.id).length > 0;
    const tHadSpouse = spousesOf(target.id).length > 0;
    addRel(m.id, target.id, 'spouse');
    // First spouse of a parent automatically becomes parent of their children.
    if (!mHadSpouse) for (const c of childrenOf(m.id)) addAuto(target.id, c, 'parent');
    if (!tHadSpouse) for (const c of childrenOf(target.id)) addAuto(m.id, c, 'parent');
  } else if (relType === 'child') {
    addRel(m.id, target.id, 'parent');
    // Every existing spouse of the parent automatically becomes a parent too.
    for (const sid of spousesOf(m.id)) addAuto(sid, target.id, 'parent');
  } else if (relType === 'parent') {
    addRel(target.id, m.id, 'parent');
    // Spouses of the new parent automatically become parents of this member.
    for (const sid of spousesOf(target.id)) addAuto(sid, m.id, 'parent');
  } else if (relType === 'sibling') {
    const parents = all("SELECT from_member FROM relations WHERE to_member = ? AND type = 'parent'", m.id).map((x) => x.from_member);
    if (!parents.length) throw bad('برای افزودن خواهر/برادر ابتدا والدین این عضو را ثبت کنید.');
    for (const pid of parents) addRel(pid, target.id, 'parent');
  } else if (relType === 'son_in_law') {
    let daughter = null;
    if (body.daughter_id) daughter = get('SELECT * FROM members WHERE id = ? AND clan_id = ?', toInt(body.daughter_id), clanId);
    if (!daughter) {
      daughter = get("SELECT c.* FROM relations r JOIN members c ON c.id = r.to_member WHERE r.from_member = ? AND r.type = 'parent' AND c.gender = 'female' ORDER BY c.id LIMIT 1", m.id);
    }
    if (!daughter && m.gender === 'female') daughter = m;
    if (!daughter) throw bad('دختر عضو انتخاب‌شده پیدا نشد؛ ابتدا دختر را به عضو متصل کنید یا دختر را انتخاب کنید.');
    if (target.gender !== 'male') throw bad('داماد باید مرد باشد.');
    const dHadSpouse = spousesOf(daughter.id).length > 0;
    addRel(daughter.id, target.id, 'spouse');
    if (!dHadSpouse) for (const c of childrenOf(daughter.id)) addAuto(target.id, c, 'parent');
  }
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'member.link', entity: 'member', entityId: id, detail: { rel_type: relType, target: target.id }, ip, clanId });
  return { ok: true, relation_id: relationId, auto_created: autoCreated, target: memberOut(target, can(ctx, 'members:pii')), relations: memberRelationsList(id) };
});

route('DELETE', '/api/relations/:id', async (params, { ctx, ip }) => {
  requireTop(ctx);
  const rid = toInt(params.id);
  const rel = get('SELECT * FROM relations WHERE id = ?', rid);
  if (!rel) throw notFound('ارتباط پیدا نشد.');
  run('DELETE FROM relations WHERE id = ?', rid);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'member.unlink', entity: 'relation', entityId: rid, detail: { from: rel.from_member, to: rel.to_member, type: rel.type }, ip, clanId: rel.clan_id });
  return { ok: true };
});

/* --------------------------- v1.8: member transfer & bulk family creation --------------------------- */

route('POST', '/api/members/:id/transfer', async (params, { req, ctx, ip }) => {
  requireTop(ctx);
  const id = toInt(params.id);
  const m = get('SELECT * FROM members WHERE id = ?', id);
  if (!m) throw notFound('عضو پیدا نشد.');
  const body = await readBody(req);
  const targetClanId = toInt(body.target_clan_id);
  if (!targetClanId || !get('SELECT id FROM clans WHERE id = ?', targetClanId)) throw bad('طایفه‌ی مقصد معتبر نیست.');
  if (targetClanId === m.clan_id) throw bad('عضو از قبل در همین طایفه است.');
  const withDependents = Boolean(body.with_dependents);
  const moveIds = new Set([m.id]);
  if (withDependents) {
    const spouses = all("SELECT CASE WHEN from_member = ? THEN to_member ELSE from_member END AS id FROM relations WHERE type = 'spouse' AND (from_member = ? OR to_member = ?)", m.id, m.id, m.id).map((r) => r.id);
    for (const sid of spouses) moveIds.add(sid);
    const kids = all("SELECT DISTINCT to_member AS id FROM relations WHERE type = 'parent' AND from_member IN (" + [...moveIds].map(() => '?').join(',') + ")", ...moveIds).map((r) => r.id);
    for (const kid of kids) moveIds.add(kid);
  }
  const ids = [...moveIds];
  const ph = ids.map(() => '?').join(',');
  tx(() => {
    run(`UPDATE members SET clan_id = ?, updated_at = datetime('now') WHERE id IN (${ph})`, targetClanId, ...ids);
    run(`UPDATE relations SET clan_id = ? WHERE from_member IN (${ph}) OR to_member IN (${ph})`, targetClanId, ...ids, ...ids);
  });
  const targetClan = get('SELECT id, name FROM clans WHERE id = ?', targetClanId);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'member.transfer', entity: 'member', entityId: m.id, detail: { from_clan: m.clan_id, to_clan: targetClanId, moved: ids.length, with_dependents: withDependents }, ip, clanId: targetClanId });
  return { ok: true, moved: ids.length, moved_ids: ids, target_clan: targetClan };
});

route('POST', '/api/members/:id/add-family', async (params, { req, ctx, ip }) => {
  requireTop(ctx);
  const id = toInt(params.id);
  const m = get('SELECT * FROM members WHERE id = ?', id);
  if (!m) throw notFound('عضو پیدا نشد.');
  const body = await readBody(req);
  const sp = body.spouse && typeof body.spouse === 'object' ? body.spouse : null;
  const children = Array.isArray(body.children) ? body.children.slice(0, 12) : [];
  if ((!sp || !str(sp.first_name, 80)) && children.length === 0) throw bad('اطلاعات همسر یا حداقل یک فرزند را وارد کنید.');
  const clanId = m.clan_id;
  const status = can(ctx, 'members:verify') ? 'verified' : 'pending';
  const created = [];

  const insertMember = (fields, generation) => {
    const r = run(
      `INSERT INTO members (clan_id, code, first_name, last_name, gender, birth_date, death_date, generation, residence, residence_country, occupation, bio, privacy, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      clanId, 'pending-code', fields.first_name, fields.last_name, fields.gender, fields.birth_date || null, null, generation,
      str(fields.residence, 200) || null, str(fields.residence_country, 60) || 'ایران', str(fields.occupation, 120) || null, str(fields.bio, 600) || null,
      ['public', 'members', 'private'].includes(fields.privacy) ? fields.privacy : 'public', status,
    );
    const mid = Number(r.lastInsertRowid);
    run('UPDATE members SET code = ? WHERE id = ?', memberCode(clanId, mid), mid);
    return get('SELECT * FROM members WHERE id = ?', mid);
  };

  tx(() => {
    let spouseId = null;
    if (sp && str(sp.first_name, 80)) {
      const spouse = insertMember({
        first_name: str(sp.first_name, 80),
        last_name: str(sp.last_name, 80) || m.last_name,
        gender: ['male', 'female'].includes(sp.gender) ? sp.gender : m.gender === 'male' ? 'female' : 'male',
        birth_date: isDate(sp.birth_date) && sp.birth_date ? sp.birth_date : null,
        occupation: sp.occupation, residence: sp.residence, privacy: sp.privacy,
      }, m.generation);
      spouseId = spouse.id;
      const hadSpouse = get("SELECT id FROM relations WHERE type = 'spouse' AND (from_member = ? OR to_member = ?) LIMIT 1", m.id, m.id);
      run('INSERT OR IGNORE INTO relations (clan_id, from_member, to_member, type) VALUES (?, ?, ?, ?)', clanId, m.id, spouseId, 'spouse');
      if (!hadSpouse) {
        const kids = all("SELECT to_member AS id FROM relations WHERE type = 'parent' AND from_member = ?", m.id).map((r) => r.id);
        for (const kid of kids) run('INSERT OR IGNORE INTO relations (clan_id, from_member, to_member, type) VALUES (?, ?, ?, ?)', clanId, spouseId, kid, 'parent');
      }
      created.push({ id: spouseId, role: 'spouse', full_name: `${spouse.first_name} ${spouse.last_name}`, code: spouse.code });
    }
    let coParent = spouseId;
    if (!coParent) {
      const s = get("SELECT CASE WHEN from_member = ? THEN to_member ELSE from_member END AS id FROM relations WHERE type = 'spouse' AND (from_member = ? OR to_member = ?) LIMIT 1", m.id, m.id, m.id);
      coParent = s ? s.id : null;
    }
    for (const c of children) {
      const first = str(c.first_name, 80);
      if (!first) continue;
      const child = insertMember({
        first_name: first,
        last_name: str(c.last_name, 80) || m.last_name,
        gender: ['male', 'female'].includes(c.gender) ? c.gender : 'male',
        birth_date: isDate(c.birth_date) && c.birth_date ? c.birth_date : null,
        occupation: c.occupation, residence: c.residence, privacy: c.privacy,
      }, Math.min(20, m.generation + 1));
      run('INSERT OR IGNORE INTO relations (clan_id, from_member, to_member, type) VALUES (?, ?, ?, ?)', clanId, m.id, child.id, 'parent');
      if (coParent) run('INSERT OR IGNORE INTO relations (clan_id, from_member, to_member, type) VALUES (?, ?, ?, ?)', clanId, coParent, child.id, 'parent');
      created.push({ id: child.id, role: 'child', full_name: `${child.first_name} ${child.last_name}`, code: child.code });
    }
  });
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'member.add_family', entity: 'member', entityId: m.id, detail: { created: created.map((c) => ({ id: c.id, role: c.role })) }, ip, clanId });
  return { ok: true, created, relations: memberRelationsList(m.id) };
});

route('GET', '/api/dispersion', async (_params, { url, ctx }) => {
  requireAuth(ctx);
  const clanId = toInt(url.searchParams.get('clan_id'));
  // v1.24 privacy: per-person rows (name + residence) are only for staff; plain members get aggregate counts
  const detailed = Boolean(ctx && can(ctx, 'members:read') && (ctx.isSuper || ctx.clanIds.size > 0));
  const where = ["m.status != 'archived'"];
  const args = [];
  if (clanId) { where.push('m.clan_id = ?'); args.push(clanId); }
  if (!detailed && !ctx.isSuper) {
    where.push("m.status = 'verified'", "m.privacy = 'public'", "(m.birth_date IS NULL OR m.birth_date = '' OR m.birth_date <= date('now','-18 years'))");
    if (ctx.clanIds.size > 0) {
      const ids = [...ctx.clanIds];
      where.push(`m.clan_id IN (${ids.map(() => '?').join(',')})`);
      args.push(...ids);
    }
  }
  const rows = all(
    `SELECT m.id, m.first_name || ' ' || m.last_name AS full_name, m.residence, m.residence_type, m.residence_country, m.clan_id, c.name AS clan_name, c.color AS clan_color
     FROM members m JOIN clans c ON c.id = m.clan_id WHERE ${where.join(' AND ')} ORDER BY m.clan_id, m.residence`,
    ...args,
  );
  const map = new Map();
  for (const r of rows) {
    const label = (r.residence || 'نامشخص').trim();
    const key = `${r.residence_type || 'روستا'}|${label}|${r.residence_country || 'ایران'}`;
    if (!map.has(key)) map.set(key, { label, type: r.residence_type || 'روستا', country: r.residence_country || 'ایران', count: 0, tribes: new Map(), members: [] });
    const g = map.get(key);
    g.count++;
    g.tribes.set(r.clan_name, (g.tribes.get(r.clan_name) || 0) + 1);
    if (detailed) g.members.push({ id: r.id, full_name: r.full_name, clan_id: r.clan_id, clan_name: r.clan_name });
  }
  const items = [...map.values()].map((g) => ({ ...g, tribes: [...g.tribes.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count) })).sort((a, b) => b.count - a.count);
  return { items, total_members: rows.length, detailed, limited: !detailed };
});

route('GET', '/api/health', async () => ({
  ok: true,
  version: VERSION,
  uptime_seconds: Math.round((Date.now() - serverStart) / 1000),
  db: 'ok',
  seeded: true,
  boot_ms: bootMs,
}));

route('GET', '/api/meta', async () => {
  const clans = get('SELECT COUNT(*) AS c FROM clans').c;
  const members = get(`SELECT COUNT(*) AS c FROM members WHERE status = 'verified' AND privacy = 'public' AND ${ADULT_SQL}`).c;
  const villages = get('SELECT COUNT(*) AS c FROM villages').c;
  return {
    platform_name: getSetting('platform_name', 'نَسَب بندپی'),
    version: VERSION,
    asteroid_default: getSetting('asteroid_default', '1') === '1',
    stats: { clans, public_members: members, villages },
  };
});

// Public main-galaxy data: connectivity-weighted golden spiral with Adabi at the centre.
route('GET', '/api/galaxy', async (_params, { url }) => {
  const eth = toInt(url.searchParams.get('ethnicity_id'));
  const ethWhere = eth ? 'WHERE c.ethnicity_id = ?' : '';
  const ethArgs = eth ? [eth] : [];
  const rows = all(
    `SELECT c.*,
       (SELECT COUNT(*) FROM members m WHERE m.clan_id = c.id AND m.status = 'verified' AND m.privacy = 'public' AND (m.birth_date IS NULL OR m.birth_date = '' OR m.birth_date <= date('now','-18 years'))) AS member_count,
       (SELECT COUNT(*) FROM members m WHERE m.clan_id = c.id AND m.status != 'archived') AS total_members
     FROM clans c ${ethWhere} ORDER BY c.id`,
    ...ethArgs,
  );
  const linkCount = {};
  for (const l of all('SELECT clan_a, clan_b FROM tribe_links')) { linkCount[l.clan_a] = (linkCount[l.clan_a] || 0) + 1; linkCount[l.clan_b] = (linkCount[l.clan_b] || 0) + 1; }
  const scored = rows.map((c) => ({
    c,
    score: (Number(c.member_count) || 0) + 3 * (linkCount[c.id] || 0) + (c.slug === 'adabi' || c.slug === 'adabon' ? 10000 : 0),
  })).sort((a, b) => b.score - a.score || a.c.id - b.c.id);
  const positions = {};
  const golden = Math.PI * (3 - Math.sqrt(5));
  scored.forEach(({ c }, idx) => {
    const t = idx / Math.max(1, scored.length - 1);
    const angle = idx * golden;
    const radius = idx === 0 ? 3.2 : 5.2 + Math.sqrt(t) * 23;
    const wobble = (((Number(c.id) * 37) % 17) / 17 - 0.5) * 0.9;
    positions[c.id] = {
      x: Number(((radius + wobble * 0.6) * Math.cos(angle)).toFixed(3)),
      y: Number((Math.sin(idx * 0.9) * 0.9 + wobble * 0.3).toFixed(3)),
      z: Number(((radius + wobble * 0.6) * Math.sin(angle)).toFixed(3)),
    };
  });
  const clans = rows.map((c) => ({
    id: c.id,
    slug: c.slug,
    name: c.name,
    surname: c.surname,
    village: c.village,
    description: c.description,
    color: c.color,
    verified: Boolean(c.verified),
    member_count: Number(c.member_count ?? 0),
    total_members: Number(c.total_members ?? 0),
    elder_name: (() => { try { const ids = JSON.parse(c.elders || '[]'); if (ids[0]) { const m = get('SELECT first_name, last_name FROM members WHERE id = ?', ids[0]); return m ? `${m.first_name} ${m.last_name}` : null; } } catch { /* ignore */ } return null; })(),
    ...positions[c.id],
  }));
  const posById = Object.fromEntries(clans.map((c) => [c.id, c]));
  const pubMembers = all(
    `SELECT m.id, m.clan_id, m.first_name, m.last_name FROM members m JOIN clans c ON c.id = m.clan_id WHERE m.status = 'verified' AND m.privacy = 'public' AND (m.birth_date IS NULL OR m.birth_date = '' OR m.birth_date <= date('now','-18 years')) ${eth ? 'AND c.ethnicity_id = ?' : ''} ORDER BY m.clan_id, m.id`,
    ...ethArgs,
  );
  // v1.16: main galaxy restored to its earlier 3D layout — every member planet orbits
  // its clan star in a small scattered ring (the flat-row experiment was moved to the
  // clan galaxies, which are now all rendered on one level plane).
  const planets = pubMembers.map((m, i) => {
    const c = posById[m.clan_id];
    if (!c) return null;
    const a = i * 2.399963;
    const r = 0.9 + ((i * 7) % 5) * 0.22;
    return { id: m.id, clan_id: m.clan_id, name: `${m.first_name} ${m.last_name}`, x: Number((c.x + Math.cos(a) * r).toFixed(2)), y: Number((c.y + Math.sin(a * 1.7) * 0.28).toFixed(2)), z: Number((c.z + Math.sin(a) * r).toFixed(2)) };
  }).filter(Boolean);
  return {
    clans,
    planets,
    ethnicity_id: eth || null,
    stats: { clans: clans.length, public_members: clans.reduce((sum, c) => sum + c.member_count, 0) },
    links: all('SELECT clan_a, clan_b, shared_members, note FROM tribe_links ORDER BY shared_members DESC'),
    arms: [],
  };
});

route('GET', '/api/clans', async (_params, { url, ctx }) => {
  const staff = Boolean(ctx && can(ctx, 'members:read'));
  const q = str(url.searchParams.get('q'), 80);
  const page = clampInt(url.searchParams.get('page'), 1, 100000, 1);
  const limit = clampInt(url.searchParams.get('limit'), 1, 60, 24);
  const where = [];
  const params = [];
  if (q) {
    where.push('(c.name LIKE ? OR c.surname LIKE ? OR c.village LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  const ethnicityId = toInt(url.searchParams.get('ethnicity_id'));
  if (ethnicityId) { where.push('c.ethnicity_id = ?'); params.push(ethnicityId); }
  const sort = str(url.searchParams.get('sort'), 20);
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = get(`SELECT COUNT(*) AS c FROM clans c ${whereSql}`, ...params).c;
  const rows = all(
    `SELECT c.*,
       (SELECT COUNT(*) FROM members m WHERE m.clan_id = c.id AND m.status = 'verified' AND m.privacy = 'public') AS member_count,
       (SELECT COUNT(*) FROM members m WHERE m.clan_id = c.id AND m.status != 'archived') AS total_members,
       (SELECT COUNT(*) FROM members m WHERE m.clan_id = c.id AND m.status = 'pending') AS pending_count,
       (SELECT name FROM clans p WHERE p.id = c.parent_clan_id) AS parent_name,
       (SELECT name FROM ethnicities e WHERE e.id = c.ethnicity_id) AS ethnicity_name,
       (SELECT COUNT(*) FROM clans s WHERE s.parent_clan_id = c.id) AS sub_tribe_count,
       (SELECT m.residence FROM members m WHERE m.clan_id = c.id AND m.residence IS NOT NULL AND m.status != 'archived' GROUP BY m.residence ORDER BY COUNT(*) DESC LIMIT 1) AS densest_region
     FROM clans c ${whereSql}
     ORDER BY ${sort === 'smallest' ? 'member_count ASC, c.id ASC' : 'member_count DESC, c.id ASC'} LIMIT ? OFFSET ?`,
    ...params,
    limit,
    (page - 1) * limit,
  );
  return {
    items: rows.map((r) => {
      const out = clanOut(r, staff && (ctx.isSuper || ctx.clanIds.has(r.id)));
      if (!staff || (!ctx.isSuper && !ctx.clanIds.has(r.id))) {
        delete out.total_members;
        delete out.pending_count;
      }
      return out;
    }),
    pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
  };
});

route('GET', '/api/clans/:id', async (params, { ctx }) => {
  const id = toInt(params.id);
  const row = get(
    `SELECT c.*,
       (SELECT COUNT(*) FROM members m WHERE m.clan_id = c.id AND m.status = 'verified' AND m.privacy = 'public') AS member_count,
       (SELECT COUNT(*) FROM members m WHERE m.clan_id = c.id AND m.status != 'archived') AS total_members,
       (SELECT COUNT(*) FROM members m WHERE m.clan_id = c.id AND m.status = 'pending') AS pending_count
     FROM clans c WHERE c.id = ?`,
    id,
  );
  if (!row) throw notFound('طایفه پیدا نشد.');
  const staff = staffCanSeeClan(ctx, id);
  return { clan: clanOut(row, staff) };
});

route('GET', '/api/clans/:id/tree', async (params, { ctx }) => {
  const id = toInt(params.id);
  // v1.24 privacy: guests get names/structure only; personal details require staff access to the clan
  const staff = staffCanSeeClan(ctx, id);
  const tree = clanTree(id, staff, staff);
  if (!tree) throw notFound('طایفه پیدا نشد.');
  return tree;
});

route('GET', '/api/announcements', async () => {
  return {
    items: all(
      `SELECT n.id, n.title, n.body, n.priority, n.created_at, u.name AS author_name
       FROM notifications n LEFT JOIN users u ON u.id = n.created_by
       WHERE n.audience = 'all' ORDER BY n.created_at DESC, n.id DESC LIMIT 20`,
    ),
  };
});

route('GET', '/api/pages', async (_params, { ctx }) => {
  const staff = Boolean(ctx && can(ctx, 'content:read'));
  const rows = staff
    ? all(
        `SELECT p.*, u.name AS author_name, c.name AS clan_name FROM pages p
         LEFT JOIN users u ON u.id = p.author_id LEFT JOIN clans c ON c.id = p.clan_id
         ORDER BY p.updated_at DESC, p.id DESC`,
      )
    : all(
        `SELECT p.id, p.slug, p.title, p.excerpt, p.body, p.status, p.clan_id, p.created_at, p.updated_at, c.name AS clan_name
         FROM pages p LEFT JOIN clans c ON c.id = p.clan_id WHERE p.status = 'published' ORDER BY p.id ASC`,
      );
  return { items: rows };
});

route('GET', '/api/pages/:key', async (params, { ctx }) => {
  const key = params.key;
  const isNumeric = /^\d+$/.test(key);
  const row = isNumeric
    ? get('SELECT p.*, u.name AS author_name, c.name AS clan_name FROM pages p LEFT JOIN users u ON u.id = p.author_id LEFT JOIN clans c ON c.id = p.clan_id WHERE p.id = ?', Number(key))
    : get('SELECT p.*, u.name AS author_name, c.name AS clan_name FROM pages p LEFT JOIN users u ON u.id = p.author_id LEFT JOIN clans c ON c.id = p.clan_id WHERE p.slug = ?', key);
  if (!row) throw notFound('صفحه پیدا نشد.');
  const staff = Boolean(ctx && can(ctx, 'content:read'));
  if (!staff && row.status !== 'published') throw notFound('صفحه پیدا نشد.');
  return { page: row };
});

route('POST', '/api/auth/login', async (_params, { req, res, ip }) => {
  const body = await readBody(req);
  const email = str(body.email, 120).toLowerCase();
  const password = String(body.password || '');
  if (!email || !password) throw bad('ایمیل و گذرواژه الزامی است.');
  if (!rateLimit(`login:${ip}`, 120, 5 * 60_000)) throw new HttpError(429, 'تعداد تلاش‌های ورود زیاد است؛ چند دقیقه بعد دوباره تلاش کنید.', 'rate_limited');
  const user = get('SELECT * FROM users WHERE email = ?', email);
  const generic = 'ایمیل یا گذرواژه نادرست است.';
  if (!user) {
    audit({ actor: email, action: 'auth.login_failed', entity: 'user', detail: { reason: 'unknown_email' }, ip });
    throw new HttpError(401, generic, 'invalid_credentials');
  }
  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) {
    throw new HttpError(423, 'حساب کاربری به‌دلیل تلاش‌های ناموفق موقتاً قفل شده است. بعداً تلاش کنید.', 'locked');
  }
  if (user.status !== 'active') throw forbidden('این حساب کاربری غیرفعال شده است.');
  if (!verifyPassword(password, user.password_hash)) {
    const attempts = Number(user.failed_attempts || 0) + 1;
    const lock = attempts >= MAX_LOGIN_ATTEMPTS ? new Date(Date.now() + LOCK_MINUTES * 60_000).toISOString() : null;
    run('UPDATE users SET failed_attempts = ?, locked_until = ? WHERE id = ?', attempts, lock, user.id);
    audit({ userId: user.id, actor: email, action: 'auth.login_failed', entity: 'user', entityId: user.id, detail: { attempts }, ip });
    throw new HttpError(401, generic, 'invalid_credentials');
  }
  run("UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = datetime('now') WHERE id = ?", user.id);
  issueRefreshToken(user.id, req, res);
  const ctx = authContext({ headers: { authorization: `Bearer ${issueAccessToken(user)}` } });
  audit({ userId: user.id, actor: user.email, action: 'auth.login', entity: 'user', entityId: user.id, ip });
  return { access_token: issueAccessToken(user), token_type: 'Bearer', expires_in: ACCESS_TTL, user: profile(ctx) };
});

/* ------------------- v1.22: phone (OTP) & Google login ------------------- */

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
function normalizeDigits(value) {
  return String(value ?? '').replace(/[۰-۹٠-٩]/g, (ch) => {
    const fa = FA_DIGITS.indexOf(ch);
    return String(fa >= 0 ? fa : AR_DIGITS.indexOf(ch));
  });
}

/** Normalizes Iranian mobile numbers to 09xxxxxxxxx (accepts +98 / 0098 / 98 / Persian digits). */
function normalizePhone(raw) {
  let v = normalizeDigits(raw).replace(/[\s\-()]/g, '');
  if (v.startsWith('+98')) v = '0' + v.slice(3);
  else if (v.startsWith('0098')) v = '0' + v.slice(4);
  else if (v.startsWith('98') && v.length === 12) v = '0' + v.slice(2);
  else if (v.startsWith('9') && v.length === 10) v = '0' + v;
  return /^09\d{9}$/.test(v) ? v : null;
}

function findUserByPhone(phone) {
  return get('SELECT * FROM users WHERE phone_hash = ? ORDER BY id LIMIT 1', blindIndex(phone));
}

function startSession(user, req, res) {
  run("UPDATE users SET failed_attempts = 0, locked_until = NULL, last_login_at = datetime('now') WHERE id = ?", user.id);
  issueRefreshToken(user.id, req, res);
  const token = issueAccessToken(user);
  const ctx = authContext({ headers: { authorization: `Bearer ${token}` } });
  return { token, ctx };
}

async function sendOtpSms(phone, text) {
  // v1.24: SMS gateway settings are managed by the top-level admin in the «تنظیمات پیامک و ورود» panel
  // (stored in the settings table) and fall back to the NASAB_SMS_WEBHOOK_URL env variable.
  const envWebhook = envGet('NASAB_SMS_WEBHOOK_URL') || SMS_WEBHOOK_URL;
  const webhook = getSetting('sms_webhook_url', '') || envWebhook;
  const sender = getSetting('sms_sender', '');
  const apiEnc = getSetting('sms_api_key_enc', '');
  let apiKey = '';
  try {
    apiKey = apiEnc ? decryptField(apiEnc) || '' : '';
  } catch {
    apiKey = '';
  }
  if (webhook) {
    try {
      const payload = { phone, text, ...(sender ? { sender } : {}), ...(apiKey ? { api_key: apiKey } : {}) };
      const r = await fetch(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
      if (!r.ok) console.error('[sms] gateway responded', r.status);
      return r.ok;
    } catch (err) {
      console.error('[sms] gateway error', err && err.message ? err.message : err);
      return false;
    }
  }
  // No SMS gateway configured: log only (never expose the code unless the explicit test flag is on).
  console.log(`[otp] ${maskPhone(phone)} → ${text.replace(/\s+/g, ' ')}`);
  return true;
}

route('POST', '/api/auth/otp/request', async (_params, { req, ip }) => {
  const body = await readBody(req);
  const phone = normalizePhone(body.phone);
  if (!phone) throw bad('شماره موبایل معتبر وارد کنید (مثال: ۰۹۱۲۱۲۳۴۵۶۷).');
  if (!rateLimit(`otp-ip:${ip}`, 60, 10 * 60_000)) throw new HttpError(429, 'تعداد درخواست کد زیاد است؛ کمی بعد دوباره تلاش کنید.', 'rate_limited');
  if (!rateLimit(`otp-phone:${phone}`, 6, 10 * 60_000)) throw new HttpError(429, 'برای این شماره چند بار کد ارسال شده؛ چند دقیقه بعد دوباره تلاش کنید.', 'rate_limited');
  // v1.23: registration is enabled — an unknown phone gets a sign-up code instead of a 404.
  const user = findUserByPhone(phone);
  if (user && user.status !== 'active') throw forbidden('این حساب کاربری غیرفعال شده است.');
  const purpose = user ? 'login' : 'register';
  const ttl = clampInt(getSetting('otp_ttl', String(OTP_TTL_SECONDS)), 60, 1800, OTP_TTL_SECONDS);
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  const codeHash = sha256(`${phone}:${code}:${JWT_SECRET}`);
  const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();
  const phoneHash = blindIndex(phone);
  run("UPDATE otp_codes SET used_at = datetime('now') WHERE phone_hash = ? AND used_at IS NULL", phoneHash);
  run('INSERT INTO otp_codes (phone_hash, code_hash, expires_at, ip) VALUES (?, ?, ?, ?)', phoneHash, codeHash, expiresAt, ip);
  const minutes = Math.max(1, Math.round(ttl / 60));
  await sendOtpSms(phone, `${purpose === 'register' ? 'کد ثبت‌نام شما' : 'کد ورود شما'} به نَسَب بندپی: ${code}\nاین کد ${minutes} دقیقه اعتبار دارد.`);
  if (user) audit({ userId: user.id, actor: user.email, action: 'auth.otp_request', entity: 'user', entityId: user.id, detail: { phone: maskPhone(phone), purpose }, ip });
  else audit({ actor: maskPhone(phone), action: 'auth.otp_request', entity: 'phone', detail: { purpose }, ip });
  return {
    ok: true,
    purpose,
    phone_masked: maskPhone(phone),
    expires_in: ttl,
    ...(otpDebugEnabled() ? { debug_code: code } : {}),
  };
});

route('POST', '/api/auth/otp/verify', async (_params, { req, res, ip }) => {
  const body = await readBody(req);
  const phone = normalizePhone(body.phone);
  const code = normalizeDigits(str(body.code, 12)).replace(/\D/g, '');
  if (!phone) throw bad('شماره موبایل معتبر وارد کنید.');
  if (!/^\d{6}$/.test(code)) throw bad('کد تأیید باید ۶ رقم باشد.');
  if (!rateLimit(`otp-verify:${ip}`, 80, 10 * 60_000)) throw new HttpError(429, 'تعداد تلاش‌ها زیاد است؛ کمی بعد دوباره تلاش کنید.', 'rate_limited');
  const phoneHash = blindIndex(phone);
  const row = get("SELECT * FROM otp_codes WHERE phone_hash = ? AND used_at IS NULL ORDER BY id DESC LIMIT 1", phoneHash);
  if (!row) throw bad('کدی برای این شماره ارسال نشده است؛ ابتدا «ارسال کد» را بزنید.');
  if (new Date(row.expires_at).getTime() < Date.now()) {
    run("UPDATE otp_codes SET used_at = datetime('now') WHERE id = ?", row.id);
    throw bad('کد تأیید منقضی شده است؛ کد جدید دریافت کنید.');
  }
  if (Number(row.attempts) >= OTP_MAX_ATTEMPTS) {
    run("UPDATE otp_codes SET used_at = datetime('now') WHERE id = ?", row.id);
    throw new HttpError(429, 'تعداد تلاش‌های نادرست زیاد است؛ کد جدید دریافت کنید.', 'otp_locked');
  }
  const expected = sha256(`${phone}:${code}:${JWT_SECRET}`);
  if (!safeEqual(expected, row.code_hash)) {
    run('UPDATE otp_codes SET attempts = attempts + 1 WHERE id = ?', row.id);
    audit({ actor: maskPhone(phone), action: 'auth.otp_failed', entity: 'otp', detail: { attempts: Number(row.attempts) + 1 }, ip });
    throw new HttpError(401, 'کد تأیید نادرست است.', 'invalid_code');
  }
  let user = findUserByPhone(phone);
  let newName = '';
  if (!user) {
    // v1.23: new phone → registration (a name is required to create the account)
    newName = str(body.name, 120);
    if (newName.length < 2) throw bad('برای ثبت‌نام، نام و نام خانوادگی را وارد کنید.');
  }
  run("UPDATE otp_codes SET used_at = datetime('now') WHERE id = ?", row.id);
  let registered = false;
  if (!user) {
    let email = `p${phone}@phone.nasab.local`;
    if (get('SELECT id FROM users WHERE email = ?', email)) email = `p${phone}-${crypto.randomBytes(2).toString('hex')}@phone.nasab.local`;
    const r = run(
      'INSERT INTO users (email, name, password_hash, phone_enc, phone_hash) VALUES (?, ?, ?, ?, ?)',
      email,
      newName,
      hashPassword(randomToken(24)),
      encryptField(phone),
      blindIndex(phone),
    );
    const memberRole = get("SELECT id FROM roles WHERE key = 'member'");
    if (memberRole) run('INSERT OR IGNORE INTO user_roles (user_id, role_id, clan_id) VALUES (?, ?, NULL)', r.lastInsertRowid, memberRole.id);
    user = get('SELECT * FROM users WHERE id = ?', r.lastInsertRowid);
    registered = true;
  }
  if (user.status !== 'active') throw forbidden('این حساب کاربری غیرفعال شده است.');
  const { token, ctx } = startSession(user, req, res);
  audit({ userId: user.id, actor: user.email, action: registered ? 'auth.register_phone' : 'auth.otp_login', entity: 'user', entityId: user.id, ip });
  return { access_token: token, token_type: 'Bearer', expires_in: ACCESS_TTL, user: profile(ctx), registered };
});

// v1.23: email registration (third priority method). New accounts always get the base «member» role.
route('POST', '/api/auth/register', async (_params, { req, res, ip }) => {
  if (!rateLimit(`register:${ip}`, 30, 60 * 60_000)) throw new HttpError(429, 'تعداد تلاش‌های ثبت‌نام زیاد است؛ کمی بعد دوباره تلاش کنید.', 'rate_limited');
  const body = await readBody(req);
  const name = str(body.name, 120);
  const email = str(body.email, 160).toLowerCase();
  const password = String(body.password || '');
  if (name.length < 2) throw bad('نام و نام خانوادگی را وارد کنید.');
  if (!isEmail(email)) throw bad('نشانی ایمیل معتبر وارد کنید.');
  if (!validPassword(password)) throw bad('گذرواژه باید حداقل ۱۰ نویسه و شامل حرف و رقم باشد.');
  if (get('SELECT id FROM users WHERE email = ?', email)) throw bad('کاربری با این ایمیل از قبل ثبت‌نام کرده است.', 'duplicate');
  const memberRole = get("SELECT id FROM roles WHERE key = 'member'");
  const r = run('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)', email, name, hashPassword(password));
  if (memberRole) run('INSERT OR IGNORE INTO user_roles (user_id, role_id, clan_id) VALUES (?, ?, NULL)', r.lastInsertRowid, memberRole.id);
  const user = get('SELECT * FROM users WHERE id = ?', r.lastInsertRowid);
  audit({ userId: user.id, actor: email, action: 'auth.register', entity: 'user', entityId: user.id, ip });
  const { token, ctx } = startSession(user, req, res);
  return { access_token: token, token_type: 'Bearer', expires_in: ACCESS_TTL, user: profile(ctx), registered: true };
});

function googleRedirectUri(req) {
  if (GOOGLE_REDIRECT_URI) return GOOGLE_REDIRECT_URI;
  const host = String(req.headers.host || `localhost:${PORT}`);
  const proto = COOKIE_SECURE || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' ? 'https' : 'http';
  return `${proto}://${host}/api/auth/google/callback`;
}

route('GET', '/api/auth/google/status', async () => ({ enabled: GOOGLE_ENABLED }));

route('GET', '/api/auth/google/start', async (_params, { req, res }) => {
  if (!GOOGLE_ENABLED) throw new HttpError(503, 'ورود با گوگل هنوز پیکربندی نشده است. (GOOGLE_CLIENT_ID و GOOGLE_CLIENT_SECRET را تنظیم کنید)', 'google_not_configured');
  const state = randomToken(24);
  const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
  run('DELETE FROM oauth_states WHERE expires_at < ?', new Date().toISOString());
  run('INSERT INTO oauth_states (state, expires_at) VALUES (?, ?)', state, expiresAt);
  const target = new URL(GOOGLE_AUTH_URL);
  target.searchParams.set('client_id', GOOGLE_CLIENT_ID);
  target.searchParams.set('redirect_uri', googleRedirectUri(req));
  target.searchParams.set('response_type', 'code');
  target.searchParams.set('scope', 'openid email profile');
  target.searchParams.set('state', state);
  target.searchParams.set('prompt', 'select_account');
  res.writeHead(302, { Location: target.toString(), 'Cache-Control': 'no-store' });
  res.end();
  return undefined;
});

route('GET', '/api/auth/google/callback', async (_params, { req, res, url, ip }) => {
  const back = (query) => {
    res.writeHead(302, { Location: `/#/login?${query}`, 'Cache-Control': 'no-store' });
    res.end();
    return undefined;
  };
  if (!GOOGLE_ENABLED) return back('google_error=not_configured');
  if (url.searchParams.get('error')) return back('google_error=cancelled');
  const code = str(url.searchParams.get('code'), 2000);
  const state = str(url.searchParams.get('state'), 200);
  if (!code || !state) return back('google_error=invalid_request');
  const st = get('SELECT * FROM oauth_states WHERE state = ?', state);
  run('DELETE FROM oauth_states WHERE state = ?', state);
  if (!st || new Date(st.expires_at).getTime() < Date.now()) return back('google_error=state_expired');
  try {
    const tokenRes = await fetch(GOOGLE_TOKEN_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        redirect_uri: googleRedirectUri(req),
        grant_type: 'authorization_code',
      }),
    });
    if (!tokenRes.ok) return back('google_error=token_exchange_failed');
    const tok = await tokenRes.json();
    if (!tok || !tok.access_token) return back('google_error=token_exchange_failed');
    const infoRes = await fetch(GOOGLE_USERINFO_URL, { headers: { Authorization: `Bearer ${tok.access_token}` } });
    if (!infoRes.ok) return back('google_error=userinfo_failed');
    const info = await infoRes.json();
    const email = str(info && info.email, 160).toLowerCase();
    if (!email || info.email_verified === false) return back('google_error=email_not_verified');
    let user = get('SELECT * FROM users WHERE email = ?', email);
    if (!user) {
      // verified Google email without an existing account → create a base «member» account
      const name = str(info.name, 120) || email.split('@')[0];
      const r = run('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)', email, name, hashPassword(randomToken(24)));
      const memberRole = get("SELECT id FROM roles WHERE key = 'member'");
      if (memberRole) run('INSERT OR IGNORE INTO user_roles (user_id, role_id, clan_id) VALUES (?, ?, NULL)', r.lastInsertRowid, memberRole.id);
      user = get('SELECT * FROM users WHERE id = ?', r.lastInsertRowid);
      audit({ userId: user.id, actor: email, action: 'auth.google_signup', entity: 'user', entityId: user.id, ip });
    }
    if (user.status !== 'active') return back('google_error=account_disabled');
    startSession(user, req, res);
    audit({ userId: user.id, actor: user.email, action: 'auth.google_login', entity: 'user', entityId: user.id, ip });
    return back('google=ok');
  } catch {
    return back('google_error=unreachable');
  }
});

route('POST', '/api/auth/refresh', async (_params, { req, res }) => {
  if (String(req.headers['x-requested-with'] || '') !== 'nasab') throw forbidden('درخواست نامعتبر است.');
  const user = rotateRefreshToken(req, res);
  const token = issueAccessToken(user);
  const ctx = authContext({ headers: { authorization: `Bearer ${token}` } });
  return { access_token: token, token_type: 'Bearer', expires_in: ACCESS_TTL, user: profile(ctx) };
});

route('POST', '/api/auth/logout', async (_params, { req, res }) => {
  const cookies = parseCookies(req);
  if (cookies[REFRESH_COOKIE]) {
    run("UPDATE refresh_tokens SET revoked_at = datetime('now') WHERE token_hash = ? AND revoked_at IS NULL", sha256(cookies[REFRESH_COOKIE]));
  }
  clearRefreshCookie(res);
  return { ok: true };
});

route('GET', '/api/auth/me', async (_params, { ctx }) => {
  requireAuth(ctx);
  return { user: profile(ctx) };
});

route('POST', '/api/auth/change-password', async (_params, { req, ctx, ip }) => {
  requireAuth(ctx);
  if (String(req.headers['x-requested-with'] || '') !== 'nasab') throw forbidden('درخواست نامعتبر است.');
  const body = await readBody(req);
  const current = String(body.current_password || '');
  const next = String(body.new_password || '');
  if (!verifyPassword(current, get('SELECT password_hash FROM users WHERE id = ?', ctx.user.id).password_hash)) throw bad('گذرواژه‌ی فعلی نادرست است.');
  if (next.length < 10 || !/[A-Za-z]/.test(next) || !/\d/.test(next)) throw bad('گذرواژه‌ی جدید باید حداقل ۱۰ نویسه و شامل حرف و رقم باشد.');
  run("UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?", hashPassword(next), ctx.user.id);
  run("UPDATE refresh_tokens SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL", ctx.user.id);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'auth.change_password', entity: 'user', entityId: ctx.user.id, ip });
  return { ok: true };
});

/* ------------------------------- clans write --------------------------- */

function validateClanBody(body, partial = false) {
  const out = {};
  if (!partial || 'name' in body) {
    out.name = str(body.name, 120);
    if (out.name.length < 3) throw bad('نام طایفه باید حداقل ۳ نویسه باشد.');
  }
  if (!partial || 'surname' in body) {
    out.surname = str(body.surname, 80);
    if (!out.surname) throw bad('نام خانوادگی طایفه الزامی است.');
  }
  if (!partial || 'village' in body) {
    out.village = str(body.village, 120);
    if (!out.village) throw bad('نام روستا/محل الزامی است.');
  }
  if (!partial || 'description' in body) out.description = str(body.description, 2000);
  if (!partial || 'color' in body) {
    out.color = str(body.color, 20) || '#e8b56a';
    if (!/^#[0-9a-fA-F]{6}$/.test(out.color)) out.color = '#e8b56a';
  }
  if ('verified' in body) out.verified = body.verified ? 1 : 0;
  return out;
}

route('POST', '/api/clans', async (_params, { req, ctx, ip }) => {
  requirePerm(ctx, 'clans:write');
  if (!ctx.isSuper) throw forbidden('ایجاد طایفه‌ی جدید فقط توسط مدیر کل انجام می‌شود.');
  const body = await readBody(req);
  const data = validateClanBody(body);
  const parentId = body.parent_clan_id ? toInt(body.parent_clan_id) : null;
  if (parentId && !get('SELECT id FROM clans WHERE id = ?', parentId)) throw bad('طایفه‌ی اصلی انتخاب‌شده معتبر نیست.');
  const ethnicityId = body.ethnicity_id ? toInt(body.ethnicity_id) : null;
  if (ethnicityId && !get('SELECT id FROM ethnicities WHERE id = ?', ethnicityId)) throw bad('قومیت انتخاب‌شده معتبر نیست.');
  const exists = get('SELECT id FROM clans WHERE name = ?', data.name);
  if (exists) throw bad('طایفه‌ای با این نام از قبل وجود دارد.', 'duplicate');
  const r = run(
    'INSERT INTO clans (slug, name, surname, village, description, color, verified, parent_clan_id, ethnicity_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    `clan-tmp-${Date.now()}`,
    data.name,
    data.surname,
    data.village,
    data.description || '',
    data.color || '#e8b56a',
    data.verified ?? 1,
    parentId,
    ethnicityId,
  );
  run('UPDATE clans SET slug = ? WHERE id = ?', `clan-${r.lastInsertRowid}`, r.lastInsertRowid);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'clan.create', entity: 'clan', entityId: r.lastInsertRowid, detail: data, ip, clanId: r.lastInsertRowid });
  return { clan: clanOut(get('SELECT *, 0 AS member_count, 0 AS total_members, 0 AS pending_count FROM clans WHERE id = ?', r.lastInsertRowid), true) };
});

route('PATCH', '/api/clans/:id', async (params, { req, ctx, ip }) => {
  const id = toInt(params.id);
  const existing = get('SELECT * FROM clans WHERE id = ?', id);
  if (!existing) throw notFound('طایفه پیدا نشد.');
  requirePerm(ctx, 'clans:write', id);
  if (!ctx.isSuper && !ctx.clanIds.has(id)) throw forbidden();
  const body = await readBody(req);
  const data = validateClanBody(body, true);
  if ('parent_clan_id' in body) {
    const pid = body.parent_clan_id ? toInt(body.parent_clan_id) : null;
    if (pid === id) throw bad('طایفه نمی‌تواند زیرطایفه‌ی خودش باشد.');
    if (pid && !get('SELECT id FROM clans WHERE id = ?', pid)) throw bad('طایفه‌ی اصلی انتخاب‌شده معتبر نیست.');
    data.parent_clan_id = pid;
  }
  if ('ethnicity_id' in body) {
    const eid = body.ethnicity_id ? toInt(body.ethnicity_id) : null;
    if (eid && !get('SELECT id FROM ethnicities WHERE id = ?', eid)) throw bad('قومیت انتخاب‌شده معتبر نیست.');
    data.ethnicity_id = eid;
  }
  const keys = Object.keys(data);
  if (!keys.length) throw bad('داده‌ای برای به‌روزرسانی ارسال نشده است.');
  const sql = keys.map((k) => `${k} = ?`).join(', ');
  run(`UPDATE clans SET ${sql}, updated_at = datetime('now') WHERE id = ?`, ...keys.map((k) => data[k]), id);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'clan.update', entity: 'clan', entityId: id, detail: data, ip, clanId: id });
  return { clan: clanOut(get('SELECT *, 0 AS member_count, 0 AS total_members, 0 AS pending_count FROM clans WHERE id = ?', id), true) };
});

route('DELETE', '/api/clans/:id', async (params, { ctx, ip }) => {
  const id = toInt(params.id);
  const existing = get('SELECT * FROM clans WHERE id = ?', id);
  if (!existing) throw notFound('طایفه پیدا نشد.');
  if (!ctx.isSuper) throw forbidden('حذف طایفه فقط توسط مدیر کل انجام می‌شود.');
  run('DELETE FROM clans WHERE id = ?', id);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'clan.delete', entity: 'clan', entityId: id, detail: { name: existing.name }, ip, clanId: null });
  return { ok: true };
});

/* ------------------------------- members ------------------------------- */

route('GET', '/api/clans/:id/members', async (params, { url, ctx }) => {
  const clanId = toInt(params.id);
  const clan = get('SELECT id, name FROM clans WHERE id = ?', clanId);
  if (!clan) throw notFound('طایفه پیدا نشد.');
  requirePerm(ctx, 'members:read', clanId);
  const q = str(url.searchParams.get('q'), 80);
  const status = str(url.searchParams.get('status'), 20);
  const privacy = str(url.searchParams.get('privacy'), 20);
  const page = clampInt(url.searchParams.get('page'), 1, 100000, 1);
  const limit = clampInt(url.searchParams.get('limit'), 1, 100, 20);
  const where = ["clan_id = ?"];
  const args = [clanId];
  if (status && ['verified', 'pending', 'archived'].includes(status)) {
    where.push('status = ?');
    args.push(status);
  } else {
    where.push("status != 'archived'");
  }
  if (privacy && ['public', 'members', 'private'].includes(privacy)) {
    where.push('privacy = ?');
    args.push(privacy);
  }
  if (q) {
    where.push('(first_name LIKE ? OR last_name LIKE ? OR occupation LIKE ? OR residence LIKE ?)');
    args.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`);
  }
  const whereSql = `WHERE ${where.join(' AND ')}`;
  const total = get(`SELECT COUNT(*) AS c FROM members ${whereSql}`, ...args).c;
  const rows = all(`SELECT * FROM members ${whereSql} ORDER BY generation, birth_date, id LIMIT ? OFFSET ?`, ...args, limit, (page - 1) * limit);
  const includePii = can(ctx, 'members:pii');
  const editable = isTop(ctx);
  return {
    items: rows.map((r) => memberOut(r, includePii, editable)),
    pii_unmasked: includePii,
    can_edit: editable,
    clan,
    pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) },
  };
});

function validateMemberBody(body, partial = false) {
  const out = {};
  const need = (key) => !partial || key in body;
  if (need('first_name')) {
    out.first_name = str(body.first_name, 80);
    if (!out.first_name) throw bad('نام الزامی است.');
  }
  if (need('last_name')) {
    out.last_name = str(body.last_name, 80);
    if (!out.last_name) throw bad('نام خانوادگی الزامی است.');
  }
  if (need('gender')) {
    out.gender = str(body.gender, 10);
    if (!['male', 'female'].includes(out.gender)) throw bad('جنسیت نامعتبر است.');
  }
  for (const key of ['birth_date', 'death_date']) {
    if (key in body) {
      const v = body[key] === null || body[key] === '' ? null : str(body[key], 10);
      if (!isDate(v)) throw bad('قالب تاریخ باید YYYY-MM-DD باشد.');
      out[key] = v;
    }
  }
  if (out.birth_date && out.death_date && out.death_date < out.birth_date) throw bad('تاریخ فوت نمی‌تواند قبل از تولد باشد.');
  if ('generation' in body) {
    const g = toInt(body.generation, 0);
    if (g === null || g < 0 || g > 20) throw bad('نسل باید عددی بین ۰ تا ۲۰ باشد.');
    out.generation = g;
  }
  for (const key of ['residence', 'occupation', 'bio', 'photo_url']) {
    if (key in body) out[key] = body[key] === null ? null : str(body[key], key === 'bio' ? 1000 : 300) || null;
  }
  if ('residence_country' in body) out.residence_country = str(body.residence_country, 60) || 'ایران';
  if ('residence_type' in body) out.residence_type = str(body.residence_type, 30) || 'روستا';
  if ('privacy' in body) {
    out.privacy = str(body.privacy, 10) || 'public';
    if (!['public', 'members', 'private'].includes(out.privacy)) throw bad('سطح حریم خصوصی نامعتبر است.');
  }
  if ('status' in body) {
    const st = str(body.status, 10);
    if (!['verified', 'pending'].includes(st)) throw bad('وضعیت نامعتبر است.');
    out.status = st;
  }
  if ('phone' in body) {
    const phone = body.phone === null || body.phone === '' ? null : str(body.phone, 20).replace(/[^\d+]/g, '');
    if (phone && !/^(\+98|0)?9\d{9}$/.test(phone)) throw bad('شماره تماس معتبر نیست (مثال: ۰۹۱۱۲۳۴۵۶۷۸).');
    out._phone = phone;
  }
  if ('national_id' in body) {
    const nid = body.national_id === null || body.national_id === '' ? null : str(body.national_id, 12).replace(/\D/g, '');
    if (nid && nid.length !== 10) throw bad('کد ملی باید ۱۰ رقم باشد.');
    out._nid = nid;
  }
  return out;
}

route('POST', '/api/clans/:id/members', async (params, { req, ctx, ip }) => {
  requireTop(ctx);
  const clanId = toInt(params.id);
  if (!get('SELECT id FROM clans WHERE id = ?', clanId)) throw notFound('طایفه پیدا نشد.');
  const body = await readBody(req);
  const data = validateMemberBody(body);
  const phone = data._phone;
  const nid = data._nid;
  delete data._phone;
  delete data._nid;
  const cols = Object.keys(data);
  const vals = cols.map((k) => data[k] ?? null);
  cols.push('clan_id');
  vals.push(clanId);
  if (phone !== undefined) {
    cols.push('phone_enc', 'phone_hash');
    vals.push(phone ? encryptField(phone) : null, phone ? blindIndex(phone) : null);
  }
  if (nid !== undefined) {
    cols.push('national_id_enc');
    vals.push(nid ? encryptField(nid) : null);
  }
  const r = run(`INSERT INTO members (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`, ...vals);
  const createdMid = Number(r.lastInsertRowid);
  run('UPDATE members SET code = ? WHERE id = ?', memberCode(clanId, createdMid), createdMid);
  if (body.parent_ids && Array.isArray(body.parent_ids)) {
    for (const pid of body.parent_ids.slice(0, 2)) {
      const p = toInt(pid);
      if (p && get('SELECT id FROM members WHERE id = ? AND clan_id = ?', p, clanId)) run('INSERT OR IGNORE INTO relations (clan_id, from_member, to_member, type) VALUES (?, ?, ?, ?)', clanId, p, r.lastInsertRowid, 'parent');
    }
  }
  if (body.spouse_id) {
    const s = toInt(body.spouse_id);
    if (s && get('SELECT id FROM members WHERE id = ? AND clan_id = ?', s, clanId)) run('INSERT OR IGNORE INTO relations (clan_id, from_member, to_member, type) VALUES (?, ?, ?, ?)', clanId, r.lastInsertRowid, s, 'spouse');
  }
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'member.create', entity: 'member', entityId: r.lastInsertRowid, detail: { clanId, name: `${data.first_name} ${data.last_name}` }, ip, clanId });
  return { member: memberOut(get('SELECT * FROM members WHERE id = ?', r.lastInsertRowid), can(ctx, 'members:pii')) };
});

route('PATCH', '/api/members/:id', async (params, { req, ctx, ip }) => {
  requireTop(ctx);
  const id = toInt(params.id);
  const existing = get('SELECT * FROM members WHERE id = ?', id);
  if (!existing) throw notFound('عضو پیدا نشد.');
  const body = await readBody(req);
  const data = validateMemberBody(body, true);
  const phone = data._phone;
  const nid = data._nid;
  delete data._phone;
  delete data._nid;
  const sets = [];
  const vals = [];
  for (const [k, v] of Object.entries(data)) {
    sets.push(`${k} = ?`);
    vals.push(v ?? null);
  }
  if (phone !== undefined) {
    sets.push('phone_enc = ?', 'phone_hash = ?');
    vals.push(phone ? encryptField(phone) : null, phone ? blindIndex(phone) : null);
  }
  if (nid !== undefined) {
    sets.push('national_id_enc = ?');
    vals.push(nid ? encryptField(nid) : null);
  }
  if (!sets.length) throw bad('داده‌ای برای به‌روزرسانی ارسال نشده است.');
  run(`UPDATE members SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = ?`, ...vals, id);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'member.update', entity: 'member', entityId: id, detail: { clanId: existing.clan_id, fields: Object.keys(data) }, ip, clanId: existing.clan_id });
  return { member: memberOut(get('SELECT * FROM members WHERE id = ?', id), can(ctx, 'members:pii')) };
});

route('POST', '/api/members/:id/verify', async (params, { ctx, ip }) => {
  requireTop(ctx);
  const id = toInt(params.id);
  const existing = get('SELECT * FROM members WHERE id = ?', id);
  if (!existing) throw notFound('عضو پیدا نشد.');
  run("UPDATE members SET status = 'verified', updated_at = datetime('now') WHERE id = ?", id);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'member.verify', entity: 'member', entityId: id, detail: { clanId: existing.clan_id }, ip, clanId: existing.clan_id });
  return { member: memberOut(get('SELECT * FROM members WHERE id = ?', id), can(ctx, 'members:pii')) };
});

route('DELETE', '/api/members/:id', async (params, { ctx, ip }) => {
  requireTop(ctx);
  const id = toInt(params.id);
  const existing = get('SELECT * FROM members WHERE id = ?', id);
  if (!existing) throw notFound('عضو پیدا نشد.');
  run("UPDATE members SET status = 'archived', updated_at = datetime('now') WHERE id = ?", id);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'member.archive', entity: 'member', entityId: id, detail: { clanId: existing.clan_id, name: `${existing.first_name} ${existing.last_name}` }, ip, clanId: existing.clan_id });
  return { ok: true };
});

route('GET', '/api/search', async (_params, { url }) => {
  const q = str(url.searchParams.get('q'), 80);
  if (!q) return { clans: [], members: [] };
  const clans = all(
    `SELECT c.id, c.name, c.surname, c.village, c.color,
       (SELECT COUNT(*) FROM members m WHERE m.clan_id = c.id AND m.status = 'verified' AND m.privacy = 'public') AS member_count
     FROM clans c WHERE c.name LIKE ? OR c.surname LIKE ? OR c.village LIKE ? ORDER BY c.id LIMIT 12`,
    `%${q}%`,
    `%${q}%`,
    `%${q}%`,
  ).map((r) => clanOut(r, false));
  const members = all(
    `SELECT m.id, m.clan_id, m.first_name, m.last_name, m.generation, m.birth_date, m.death_date, m.occupation, c.name AS clan_name
     FROM members m JOIN clans c ON c.id = m.clan_id
     WHERE m.status = 'verified' AND m.privacy = 'public' AND (m.first_name LIKE ? OR m.last_name LIKE ?)
     ORDER BY m.id LIMIT 20`,
    `%${q}%`,
    `%${q}%`,
  ).map((r) => ({ id: r.id, clan_id: r.clan_id, full_name: `${r.first_name} ${r.last_name}`, generation: r.generation, clan_name: r.clan_name, occupation: r.occupation }));
  return { clans, members };
});

/* ------------------------------- users --------------------------------- */

function userOut(u) {
  const roles = all(
    `SELECT r.key, r.name, ur.clan_id, c.name AS clan_name FROM user_roles ur JOIN roles r ON r.id = ur.role_id
     LEFT JOIN clans c ON c.id = ur.clan_id WHERE ur.user_id = ?`,
    u.id,
  );
  return {
    id: u.id,
    email: u.email,
    name: u.name,
    status: u.status,
    last_login_at: u.last_login_at,
    locked_until: u.locked_until,
    created_at: u.created_at,
    roles,
  };
}

function validPassword(pw) {
  return typeof pw === 'string' && pw.length >= 10 && /[A-Za-z]/.test(pw) && /\d/.test(pw);
}

route('GET', '/api/users', async (_params, { ctx }) => {
  requirePerm(ctx, 'users:read');
  let users = all('SELECT id, email, name, status, last_login_at, locked_until, created_at FROM users ORDER BY id');
  if (!ctx.isSuper) {
    // clan admins only see users that belong to their clan(s) or themselves
    users = users.filter((u) => {
      if (u.id === ctx.user.id) return true;
      const roles = all('SELECT clan_id FROM user_roles WHERE user_id = ?', u.id);
      return roles.some((r) => r.clan_id !== null && ctx.clanIds.has(r.clan_id));
    });
  }
  return { items: users.map(userOut) };
});

route('POST', '/api/users', async (_params, { req, ctx, ip }) => {
  requirePerm(ctx, 'users:manage');
  const body = await readBody(req);
  const email = str(body.email, 120).toLowerCase();
  const name = str(body.name, 120);
  const password = String(body.password || '');
  const roleKey = str(body.role_key, 30);
  const clanId = toInt(body.clan_id);
  if (!isEmail(email)) throw bad('ایمیل معتبر نیست.');
  if (name.length < 2) throw bad('نام کاربر الزامی است.');
  if (!validPassword(password)) throw bad('گذرواژه باید حداقل ۱۰ نویسه و شامل حرف و رقم باشد.');
  const role = get('SELECT * FROM roles WHERE key = ?', roleKey);
  if (!role) throw bad('نقش انتخاب‌شده معتبر نیست.');
  if (roleKey === 'creator' && !ctx.isCreator) throw forbidden('فقط سازنده می‌تواند نقش سازنده را اعطا کند.');
  if (roleKey === 'super_admin' && !ctx.isSuper) throw forbidden('فقط مدیر کل می‌تواند نقش مدیر کل را اعطا کند.');
  if (['clan_admin', 'editor', 'verifier'].includes(roleKey)) {
    if (!clanId || !get('SELECT id FROM clans WHERE id = ?', clanId)) throw bad('برای این نقش انتخاب طایفه الزامی است.');
    if (!ctx.isSuper && !ctx.clanIds.has(clanId)) throw forbidden();
  }
  if (get('SELECT id FROM users WHERE email = ?', email)) throw bad('کاربری با این ایمیل از قبل وجود دارد.', 'duplicate');
  let phone = null;
  if (body.phone !== undefined && String(body.phone).trim() !== '') {
    phone = normalizePhone(body.phone);
    if (!phone) throw bad('شماره موبایل معتبر نیست.');
    if (get('SELECT id FROM users WHERE phone_hash = ?', blindIndex(phone))) throw bad('این شماره موبایل قبلاً برای کاربر دیگری ثبت شده است.', 'duplicate');
  }
  const r = run('INSERT INTO users (email, name, password_hash, phone_enc, phone_hash) VALUES (?, ?, ?, ?, ?)', email, name, hashPassword(password), phone ? encryptField(phone) : null, phone ? blindIndex(phone) : null);
  run('INSERT INTO user_roles (user_id, role_id, clan_id) VALUES (?, ?, ?)', r.lastInsertRowid, role.id, ['clan_admin', 'editor', 'verifier'].includes(roleKey) ? clanId : null);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'user.create', entity: 'user', entityId: r.lastInsertRowid, detail: { email, role_key: roleKey, clan_id: clanId }, ip, clanId: ctx.isSuper ? clanId : ctx.clanIds.has(clanId) ? clanId : null });
  return { user: userOut(get('SELECT id, email, name, status, last_login_at, locked_until, created_at FROM users WHERE id = ?', r.lastInsertRowid)) };
});

route('PATCH', '/api/users/:id', async (params, { req, ctx, ip }) => {
  requirePerm(ctx, 'users:manage');
  const id = toInt(params.id);
  const existing = get('SELECT * FROM users WHERE id = ?', id);
  if (!existing) throw notFound('کاربر پیدا نشد.');
  const body = await readBody(req);
  const targetRoles = all('SELECT r.key, ur.clan_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ?', id);
  if (targetRoles.some((r) => r.key === 'creator') && !ctx.isCreator) throw forbidden('حساب سازنده فقط توسط خود سازنده قابل تغییر است.');
  if (!ctx.isSuper) {
    const inScope = targetRoles.some((r) => r.clan_id !== null && ctx.clanIds.has(r.clan_id));
    if (!inScope) throw forbidden('شما فقط می‌توانید کاربران طایفه‌ی خود را مدیریت کنید.');
    if (targetRoles.some((r) => r.key === 'super_admin')) throw forbidden();
  }
  const sets = [];
  const vals = [];
  if ('name' in body) {
    const name = str(body.name, 120);
    if (name.length < 2) throw bad('نام کاربر الزامی است.');
    sets.push('name = ?');
    vals.push(name);
  }
  if ('status' in body) {
    const st = str(body.status, 12);
    if (!['active', 'suspended'].includes(st)) throw bad('وضعیت نامعتبر است.');
    if (id === ctx.user.id && st === 'suspended') throw bad('نمی‌توانید حساب خودتان را تعلیق کنید.');
    if (targetRoles.some((r) => r.key === 'creator') && st === 'suspended') throw forbidden('حساب سازنده قابل تعلیق نیست.');
    if (targetRoles.some((r) => r.key === 'super_admin') && st === 'suspended') {
      const otherSupers = get(
        "SELECT COUNT(*) AS c FROM user_roles ur JOIN roles r ON r.id = ur.role_id JOIN users u ON u.id = ur.user_id WHERE r.key = 'super_admin' AND ur.clan_id IS NULL AND u.status = 'active' AND u.id != ?",
        id,
      ).c;
      if (otherSupers === 0) throw bad('حداقل یک مدیر کل فعال باید باقی بماند.');
    }
    sets.push('status = ?');
    vals.push(st);
    if (st === 'suspended') run("UPDATE refresh_tokens SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL", id);
  }
  if ('password' in body && body.password) {
    if (!validPassword(String(body.password))) throw bad('گذرواژه باید حداقل ۱۰ نویسه و شامل حرف و رقم باشد.');
    sets.push('password_hash = ?');
    vals.push(hashPassword(String(body.password)));
    run("UPDATE refresh_tokens SET revoked_at = datetime('now') WHERE user_id = ? AND revoked_at IS NULL", id);
  }
  if ('phone' in body) {
    const rawPhone = String(body.phone ?? '').trim();
    if (rawPhone === '') {
      sets.push('phone_enc = NULL', 'phone_hash = NULL');
    } else {
      const phone = normalizePhone(rawPhone);
      if (!phone) throw bad('شماره موبایل معتبر نیست.');
      if (get('SELECT id FROM users WHERE phone_hash = ? AND id != ?', blindIndex(phone), id)) throw bad('این شماره موبایل قبلاً برای کاربر دیگری ثبت شده است.', 'duplicate');
      sets.push('phone_enc = ?', 'phone_hash = ?');
      vals.push(encryptField(phone), blindIndex(phone));
    }
  }
  if ('role_key' in body) {
    const roleKey = str(body.role_key, 30);
    const clanId = toInt(body.clan_id);
    const role = get('SELECT * FROM roles WHERE key = ?', roleKey);
    if (!role) throw bad('نقش انتخاب‌شده معتبر نیست.');
    if (roleKey === 'creator' && !ctx.isCreator) throw forbidden('فقط سازنده می‌تواند نقش سازنده را اعطا کند.');
    if (targetRoles.some((r) => r.key === 'creator') && roleKey !== 'creator') throw bad('نقش سازنده قابل تغییر نیست.');
    if (roleKey === 'super_admin' && !ctx.isSuper) throw forbidden();
    if (['clan_admin', 'editor', 'verifier'].includes(roleKey)) {
      if (!clanId || !get('SELECT id FROM clans WHERE id = ?', clanId)) throw bad('برای این نقش انتخاب طایفه الزامی است.');
      if (!ctx.isSuper && !ctx.clanIds.has(clanId)) throw forbidden();
    }
    tx(() => {
      run('DELETE FROM user_roles WHERE user_id = ?', id);
      run('INSERT INTO user_roles (user_id, role_id, clan_id) VALUES (?, ?, ?)', id, role.id, ['clan_admin', 'editor', 'verifier'].includes(roleKey) ? clanId : null);
    });
  }
  if (sets.length) run(`UPDATE users SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = ?`, ...vals, id);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'user.update', entity: 'user', entityId: id, detail: { fields: Object.keys(body).filter((k) => k !== 'password') }, ip, clanId: ctx.isSuper ? null : [...ctx.clanIds][0] ?? null });
  return { user: userOut(get('SELECT id, email, name, status, last_login_at, locked_until, created_at FROM users WHERE id = ?', id)) };
});

/* ------------------------------- roles --------------------------------- */

route('GET', '/api/roles', async (_params, { ctx }) => {
  requirePerm(ctx, 'roles:read');
  const roles = all('SELECT * FROM roles ORDER BY id').map((r) => ({
    ...r,
    permissions: all('SELECT p.key FROM role_permissions rp JOIN permissions p ON p.id = rp.permission_id WHERE rp.role_id = ?', r.id).map((x) => x.key),
    user_count: get('SELECT COUNT(*) AS c FROM user_roles WHERE role_id = ?', r.id).c,
  }));
  return { items: roles };
});

route('GET', '/api/permissions', async (_params, { ctx }) => {
  requirePerm(ctx, 'roles:read');
  return { items: all('SELECT key, name, group_name FROM permissions ORDER BY id') };
});

route('POST', '/api/roles', async (_params, { req, ctx, ip }) => {
  if (!ctx) throw unauthorized();
  // v1.18: creating custom roles is reserved strictly to the super-admin («مدیر کل») role.
  if (!ctx.isSuper) throw forbidden('ساخت نقش جدید فقط توسط مدیر کل امکان‌پذیر است.');
  const body = await readBody(req);
  const name = str(body.name, 80);
  const description = str(body.description, 300);
  if (name.length < 3) throw bad('نام نقش را وارد کنید (حداقل ۳ نویسه).');
  if (get('SELECT id FROM roles WHERE name = ?', name)) throw bad('نقشی با این نام از قبل وجود دارد.', 'duplicate');
  let key = str(body.key, 40).toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  if (!key) key = `custom_${Date.now().toString(36)}_${crypto.randomBytes(2).toString('hex')}`;
  if (ROLES.some((r) => r.key === key)) throw bad('این کلید رزرو شده است.');
  if (get('SELECT id FROM roles WHERE key = ?', key)) throw bad('کلید نقش تکراری است؛ کلید دیگری انتخاب کنید.', 'duplicate');
  const keys = Array.isArray(body.permissions) ? [...new Set(body.permissions.map((k) => str(k, 60)))].filter(Boolean) : [];
  const valid = new Set(all('SELECT key FROM permissions').map((p) => p.key));
  for (const k of keys) if (!valid.has(k)) throw bad(`دسترسی نامعتبر: ${k}`);
  const desc = description || 'نقش سفارشی با دسترسی‌های انتخاب‌شده توسط مدیر کل';
  let roleId = 0;
  tx(() => {
    const r = run('INSERT INTO roles (key, name, description) VALUES (?, ?, ?)', key, name, desc);
    roleId = r.lastInsertRowid;
    for (const k of keys) {
      const perm = get('SELECT id FROM permissions WHERE key = ?', k);
      run('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)', roleId, perm.id);
    }
  });
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'role.create', entity: 'role', entityId: key, detail: { name, permissions: keys }, ip });
  return { ok: true, role: { id: roleId, key, name, description: desc, permissions: keys, user_count: 0 } };
});

route('PATCH', '/api/roles/:key/permissions', async (params, { req, ctx, ip }) => {
  requirePerm(ctx, 'roles:manage');
  const role = get('SELECT * FROM roles WHERE key = ?', params.key);
  if (!role) throw notFound('نقش پیدا نشد.');
  if (ROLES.some((r) => r.key === role.key)) throw bad('دسترسی‌های نقش‌های استاندارد قابل تغییر نیستند.');
  const body = await readBody(req);
  const keys = Array.isArray(body.permissions) ? [...new Set(body.permissions.map((k) => str(k, 60)))].filter(Boolean) : [];
  const valid = new Set(all('SELECT key FROM permissions').map((p) => p.key));
  for (const k of keys) if (!valid.has(k)) throw bad(`دسترسی نامعتبر: ${k}`);
  tx(() => {
    run('DELETE FROM role_permissions WHERE role_id = ?', role.id);
    for (const k of keys) {
      const p = get('SELECT id FROM permissions WHERE key = ?', k);
      run('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)', role.id, p.id);
    }
  });
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'role.permissions_update', entity: 'role', entityId: role.key, detail: { permissions: keys }, ip });
  return { ok: true, permissions: keys };
});

/* ------------------------------- content ------------------------------- */

function pageScopeOk(ctx, page) {
  if (ctx.isSuper) return true;
  if (page.clan_id === null || page.clan_id === undefined) return false;
  return ctx.clanIds.has(Number(page.clan_id));
}

route('POST', '/api/pages', async (_params, { req, ctx, ip }) => {
  requirePerm(ctx, 'content:manage');
  const body = await readBody(req);
  const title = str(body.title, 180);
  const bodyText = str(body.body, 20000);
  if (title.length < 3) throw bad('عنوان صفحه باید حداقل ۳ نویسه باشد.');
  if (bodyText.length < 10) throw bad('متن صفحه باید حداقل ۱۰ نویسه باشد.');
  const clanId = toInt(body.clan_id);
  if (clanId !== null) {
    if (!get('SELECT id FROM clans WHERE id = ?', clanId)) throw bad('طایفه‌ی انتخاب‌شده معتبر نیست.');
    if (!ctx.isSuper && !ctx.clanIds.has(clanId)) throw forbidden();
  } else if (!ctx.isSuper) {
    throw forbidden('ایجاد صفحه‌ی سراسری فقط توسط مدیر کل انجام می‌شود.');
  }
  let slug = str(body.slug, 100).toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (!slug) slug = `page-${Date.now().toString(36)}`;
  if (get('SELECT id FROM pages WHERE slug = ?', slug)) slug = `${slug}-${crypto.randomBytes(2).toString('hex')}`;
  const status = body.status === 'draft' ? 'draft' : 'published';
  const r = run('INSERT INTO pages (slug, title, excerpt, body, status, clan_id, author_id) VALUES (?, ?, ?, ?, ?, ?, ?)', slug, title, str(body.excerpt, 400), bodyText, status, clanId, ctx.user.id);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'page.create', entity: 'page', entityId: r.lastInsertRowid, detail: { title, clan_id: clanId }, ip, clanId });
  return { page: get('SELECT * FROM pages WHERE id = ?', r.lastInsertRowid) };
});

route('PATCH', '/api/pages/:id', async (params, { req, ctx, ip }) => {
  requirePerm(ctx, 'content:manage');
  const id = toInt(params.id);
  const page = get('SELECT * FROM pages WHERE id = ?', id);
  if (!page) throw notFound('صفحه پیدا نشد.');
  if (!pageScopeOk(ctx, page)) throw forbidden();
  const body = await readBody(req);
  const sets = [];
  const vals = [];
  if ('title' in body) {
    const title = str(body.title, 180);
    if (title.length < 3) throw bad('عنوان صفحه باید حداقل ۳ نویسه باشد.');
    sets.push('title = ?');
    vals.push(title);
  }
  if ('excerpt' in body) {
    sets.push('excerpt = ?');
    vals.push(str(body.excerpt, 400));
  }
  if ('body' in body) {
    const b = str(body.body, 20000);
    if (b.length < 10) throw bad('متن صفحه باید حداقل ۱۰ نویسه باشد.');
    sets.push('body = ?');
    vals.push(b);
  }
  if ('status' in body) {
    sets.push('status = ?');
    vals.push(body.status === 'draft' ? 'draft' : 'published');
  }
  if (!sets.length) throw bad('داده‌ای برای به‌روزرسانی ارسال نشده است.');
  run(`UPDATE pages SET ${sets.join(', ')}, updated_at = datetime('now') WHERE id = ?`, ...vals, id);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'page.update', entity: 'page', entityId: id, detail: { fields: Object.keys(body) }, ip, clanId: page.clan_id });
  return { page: get('SELECT * FROM pages WHERE id = ?', id) };
});

route('DELETE', '/api/pages/:id', async (params, { ctx, ip }) => {
  requirePerm(ctx, 'content:manage');
  const id = toInt(params.id);
  const page = get('SELECT * FROM pages WHERE id = ?', id);
  if (!page) throw notFound('صفحه پیدا نشد.');
  if (!pageScopeOk(ctx, page)) throw forbidden();
  run('DELETE FROM pages WHERE id = ?', id);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'page.delete', entity: 'page', entityId: id, detail: { title: page.title }, ip, clanId: page.clan_id });
  return { ok: true };
});

/* ---------------------------- notifications ---------------------------- */

route('GET', '/api/notifications', async (_params, { ctx }) => {
  requireAuth(ctx);
  return { items: visibleNotifications(ctx).map((n) => ({ ...n, is_read: Boolean(n.read_at) })) };
});

route('POST', '/api/notifications', async (_params, { req, ctx, ip }) => {
  requirePerm(ctx, 'notifications:send');
  const body = await readBody(req);
  const title = str(body.title, 180);
  const bodyText = str(body.body, 5000);
  if (title.length < 3) throw bad('عنوان اطلاعیه باید حداقل ۳ نویسه باشد.');
  if (bodyText.length < 5) throw bad('متن اطلاعیه الزامی است.');
  let audience = str(body.audience, 12) || 'all';
  if (!['all', 'clan', 'role', 'user'].includes(audience)) throw bad('مخاطب اطلاعیه نامعتبر است.');
  let clanId = toInt(body.clan_id);
  const roleKey = str(body.role_key, 30) || null;
  const userId = toInt(body.user_id);
  if (!ctx.isSuper) {
    audience = 'clan';
    clanId = clanId ?? [...ctx.clanIds][0] ?? null;
    if (!clanId || !ctx.clanIds.has(clanId)) throw forbidden('شما فقط برای طایفه‌ی خود می‌توانید اطلاعیه ارسال کنید.');
  }
  if (audience === 'clan' && (!clanId || !get('SELECT id FROM clans WHERE id = ?', clanId))) throw bad('طایفه‌ی مخاطب معتبر نیست.');
  if (audience === 'role' && !get('SELECT id FROM roles WHERE key = ?', roleKey)) throw bad('نقش مخاطب معتبر نیست.');
  if (audience === 'user' && (!userId || !get('SELECT id FROM users WHERE id = ?', userId))) throw bad('کاربر مخاطب معتبر نیست.');
  const priority = ['normal', 'important', 'urgent'].includes(body.priority) ? body.priority : 'normal';
  const r = run('INSERT INTO notifications (title, body, audience, clan_id, role_key, user_id, priority, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', title, bodyText, audience, audience === 'clan' ? clanId : null, audience === 'role' ? roleKey : null, audience === 'user' ? userId : null, priority, ctx.user.id);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'notification.send', entity: 'notification', entityId: r.lastInsertRowid, detail: { title, audience, clanId }, ip, clanId: audience === 'clan' ? clanId : null });
  return { notification: get('SELECT * FROM notifications WHERE id = ?', r.lastInsertRowid) };
});

route('POST', '/api/notifications/:id/read', async (params, { ctx }) => {
  requireAuth(ctx);
  const id = toInt(params.id);
  if (!get('SELECT id FROM notifications WHERE id = ?', id)) throw notFound('اطلاعیه پیدا نشد.');
  run('INSERT OR IGNORE INTO notification_reads (notification_id, user_id) VALUES (?, ?)', id, ctx.user.id);
  return { ok: true };
});

/* ------------------------------- reports ------------------------------- */

function scopeClanIds(ctx) {
  return ctx.isSuper ? all('SELECT id FROM clans').map((r) => r.id) : [...ctx.clanIds];
}

route('GET', '/api/reports/overview', async (_params, { ctx }) => {
  requirePerm(ctx, 'reports:read');
  const ids = scopeClanIds(ctx);
  if (!ids.length) throw forbidden();
  const inSql = ids.map(() => '?').join(',');
  const activeMembers = get(`SELECT COUNT(*) AS c FROM members WHERE clan_id IN (${inSql}) AND status != 'archived'`, ...ids).c;
  const pending = get(`SELECT COUNT(*) AS c FROM members WHERE clan_id IN (${inSql}) AND status = 'pending'`, ...ids).c;
  const verified = get(`SELECT COUNT(*) AS c FROM members WHERE clan_id IN (${inSql}) AND status = 'verified'`, ...ids).c;
  const byRegion = [];
  const byGeneration = all(
    `SELECT generation, COUNT(*) AS count FROM members WHERE clan_id IN (${inSql}) AND status != 'archived' GROUP BY generation ORDER BY generation`,
    ...ids,
  );
  const byPrivacy = all(`SELECT privacy, COUNT(*) AS count FROM members WHERE clan_id IN (${inSql}) AND status != 'archived' GROUP BY privacy`, ...ids);
  const topClans = all(
    `SELECT c.id, c.name, c.village, COUNT(m.id) AS members,
       SUM(CASE WHEN m.status = 'pending' THEN 1 ELSE 0 END) AS pending
     FROM clans c LEFT JOIN members m ON m.clan_id = c.id AND m.status != 'archived'
     WHERE c.id IN (${inSql}) GROUP BY c.id ORDER BY members DESC, c.id ASC LIMIT 8`,
    ...ids,
  );
  const recentAudit = can(ctx, 'audit:read')
    ? all(
        `SELECT a.id, a.actor, a.action, a.entity, a.entity_id, a.detail, a.clan_id, a.created_at FROM audit_logs a
         WHERE ${ctx.isSuper ? '1 = 1' : `(a.clan_id IN (${inSql}) OR a.user_id = ?)`} ORDER BY a.id DESC LIMIT 10`,
        ...(ctx.isSuper ? [] : [...ids, ctx.user.id]),
      )
    : [];
  const users = ctx.isSuper ? get('SELECT COUNT(*) AS c FROM users').c : null;
  const clansTotal = get(`SELECT COUNT(*) AS c FROM clans WHERE id IN (${inSql})`, ...ids).c;
  // v1.17: demographics — average age, gender split and age brackets of members with a birth date
  const demoRows = all(`SELECT gender, birth_date, death_date FROM members WHERE clan_id IN (${inSql}) AND status != 'archived' AND birth_date IS NOT NULL AND birth_date != ''`, ...ids);
  const ageGroups = [
    { key: '0-17', label: 'کودک و نوجوان (تا ۱۷ سال)', min: 0, max: 17, count: 0 },
    { key: '18-29', label: 'جوان (۱۸ تا ۲۹ سال)', min: 18, max: 29, count: 0 },
    { key: '30-44', label: 'میانسال (۳۰ تا ۴۴ سال)', min: 30, max: 44, count: 0 },
    { key: '45-59', label: 'میانسال ارشد (۴۵ تا ۵۹ سال)', min: 45, max: 59, count: 0 },
    { key: '60+', label: 'سالمند (۶۰ سال و بیشتر)', min: 60, max: 200, count: 0 },
  ];
  let ageSum = 0;
  let withAge = 0;
  const genderCounts = { male: 0, female: 0 };
  const today = new Date();
  for (const row of demoRows) {
    const born = new Date(`${row.birth_date}T00:00:00Z`);
    if (Number.isNaN(born.getTime())) continue;
    const end = row.death_date ? new Date(`${row.death_date}T00:00:00Z`) : today;
    if (Number.isNaN(end.getTime())) continue;
    let age = end.getUTCFullYear() - born.getUTCFullYear();
    const md = end.getUTCMonth() - born.getUTCMonth();
    if (md < 0 || (md === 0 && end.getUTCDate() < born.getUTCDate())) age -= 1;
    if (age < 0 || age > 130) continue;
    ageSum += age;
    withAge += 1;
    if (row.gender === 'male') genderCounts.male += 1;
    else if (row.gender === 'female') genderCounts.female += 1;
    const group = ageGroups.find((g) => age >= g.min && age <= g.max);
    if (group) group.count += 1;
  }
  const demographics = {
    average_age: withAge ? Math.round((ageSum / withAge) * 10) / 10 : null,
    with_age: withAge,
    without_age: Math.max(0, activeMembers - withAge),
    total: activeMembers,
    gender: { male: genderCounts.male, female: genderCounts.female },
    age_groups: ageGroups.map(({ key, label, count }) => ({ key, label, count })),
  };
  return {
    scope: ctx.isSuper ? 'global' : 'clan',
    totals: { clans: clansTotal, members: activeMembers, verified, pending, users, pages: get('SELECT COUNT(*) AS c FROM pages').c, notifications: get('SELECT COUNT(*) AS c FROM notifications').c },
    byRegion,
    byGeneration,
    byPrivacy,
    demographics,
    topClans,
    recentAudit,
  };
});

route('GET', '/api/reports/members.csv', async (_params, { ctx, res, ip }) => {
  // member-level exports contain personal data → top levels only (creator + super admin)
  requireTop(ctx);
  const ids = scopeClanIds(ctx);
  if (!ids.length) throw forbidden();
  const inSql = ids.map(() => '?').join(',');
  const rows = all(
    `SELECT m.id, c.name AS clan_name, m.first_name, m.last_name, m.gender, m.birth_date, m.death_date, m.generation, m.status, m.privacy, m.residence, m.occupation
     FROM members m JOIN clans c ON c.id = m.clan_id WHERE m.clan_id IN (${inSql}) AND m.status != 'archived' ORDER BY m.clan_id, m.generation, m.id`,
    ...ids,
  );
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const header = ['id', 'clan', 'first_name', 'last_name', 'gender', 'birth_date', 'death_date', 'generation', 'status', 'privacy', 'residence', 'occupation'];
  const csv = '\uFEFF' + [header.join(','), ...rows.map((r) => [r.id, r.clan_name, r.first_name, r.last_name, r.gender, r.birth_date, r.death_date, r.generation, r.status, r.privacy, r.residence, r.occupation].map(esc).join(','))].join('\r\n');
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'report.export_csv', entity: 'report', detail: { rows: rows.length }, ip });
  res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="nasab-members.csv"', 'Cache-Control': 'no-store' });
  res.end(csv);
  return undefined;
});

/* ------------------------------- audit --------------------------------- */

route('GET', '/api/audit', async (_params, { url, ctx }) => {
  // v1.24: audit log is restricted to the highest user level only (creator + super admin)
  requireTop(ctx, 'لاگ ممیزی فقط برای بالاترین سطح کاربری (سازنده و مدیر کل) قابل دسترسی است.');
  const page = clampInt(url.searchParams.get('page'), 1, 100000, 1);
  const limit = clampInt(url.searchParams.get('limit'), 1, 100, 25);
  const q = str(url.searchParams.get('q'), 80);
  const where = [];
  const args = [];
  if (q) {
    where.push('(actor LIKE ? OR action LIKE ? OR detail LIKE ?)');
    args.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = get(`SELECT COUNT(*) AS c FROM audit_logs ${whereSql}`, ...args).c;
  const items = all(`SELECT * FROM audit_logs ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`, ...args, limit, (page - 1) * limit);
  return { items, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } };
});

/* ------------------------------- backups ------------------------------- */

route('GET', '/api/backups', async (_params, { ctx }) => {
  requirePerm(ctx, 'backups:read');
  return { items: all('SELECT b.*, u.name AS created_by_name FROM backups b LEFT JOIN users u ON u.id = b.created_by ORDER BY b.id DESC LIMIT 50') };
});

route('POST', '/api/backups', async (_params, { req, ctx, ip }) => {
  requirePerm(ctx, 'backups:manage');
  const body = await readBody(req);
  const row = createBackup(body.note || '', { ...ctx, ip });
  return { backup: row };
});

route('GET', '/api/backups/:id/download', async (params, { ctx, res }) => {
  requirePerm(ctx, 'backups:read');
  if (IS_WORKER) throw new HttpError(503, 'دانلود پشتیبان در استقرار Cloudflare در دسترس نیست.', 'not_supported');
  const row = get('SELECT * FROM backups WHERE id = ?', toInt(params.id));
  if (!row) throw notFound('پشتیبان پیدا نشد.');
  const file = path.join(BACKUP_DIR, row.filename);
  if (!fs.existsSync(file)) throw notFound('فایل پشتیبان روی دیسک موجود نیست.');
  const stat = fs.statSync(file);
  res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Content-Disposition': `attachment; filename="${row.filename}"`, 'Content-Length': stat.size, 'Cache-Control': 'no-store' });
  fs.createReadStream(file).pipe(res);
  return undefined;
});

route('POST', '/api/backups/:id/verify', async (params, { ctx }) => {
  requirePerm(ctx, 'backups:read');
  if (IS_WORKER) return { ok: false, reason: 'not_supported_on_workers' };
  const row = get('SELECT * FROM backups WHERE id = ?', toInt(params.id));
  if (!row) throw notFound('پشتیبان پیدا نشد.');
  const file = path.join(BACKUP_DIR, row.filename);
  if (!fs.existsSync(file)) return { ok: false, reason: 'missing_file' };
  const hash = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const ok = hash === row.sha256;
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'backup.verify', entity: 'backup', entityId: row.id, detail: { ok }, ip: ctx.ip || '' });
  return { ok, expected: row.sha256, actual: hash };
});

/* ====================================================================== */
/*  About the creator, uploads & active users (v1.17)                      */
/* ====================================================================== */

const ABOUT_DEFAULTS = {
  kicker: 'درباره سازنده',
  name: 'امین جباری فیروزجاه',
  role: 'دبیر رشته‌های گرافیک، فتوگرافیک، عکاسی و هنر · طراح گرافیک و طراح UI بازی',
  lead: 'طراح گرافیک، مدرس و طراح رابط کاربری بازی و صفحات وب؛ علاقه‌مند به طراحی گرافیک، چاپ و تبلیغات، طراحی UI بازی و ساخت تجربه‌های دیجیتال برای بازی‌های پلتفرمی و اینتراکتیو شهربازی.',
  logo_url: '',
  image_url: '',
  intro_title: 'معرفی کامل',
  intro_text: 'امین جباری فیروزجاه دبیر رشته‌های گرافیک، فتوگرافیک، عکاسی و هنر است و به طراحی گرافیک، چاپ و تبلیغات و طراحی UI بازی و صفحات وب علاقه‌مند است. او در آموزش و پرورش و در یک شرکت بازی‌سازی (با بازی‌های پلتفرمی و اینتراکتیو شهربازی) شاغل است و با مجموعه‌های مختلف در امور چاپ و تبلیغات، طراحی بنر و راه‌اندازی انواع سایت فروشگاهی و شخصی همکاری دارد.\n\nتمرکز او بر طراحی رابط کاربری بازی (UI بازی) و ساخت هویت‌های بصری منسجم برای برندها، فروشگاه‌ها و مجموعه‌های فرهنگی و آموزشی است؛ از ایده‌پردازی و طراحی گرافیکی تا اجرای نهایی چاپ، بنر و صفحات وب.',
  tags: ['طراحی گرافیک', 'چاپ و تبلیغات', 'طراحی بنر', 'طراحی UI بازی', 'طراحی صفحات وب', 'سایت فروشگاهی', 'سایت شخصی', 'عکاسی و فتوگرافیک', 'آموزش هنر'],
  expertise: [
    { icon: 'teach', title: 'آموزش و تدریس', desc: 'دبیر رشته‌های گرافیک، فتوگرافیک، عکاسی و هنر' },
    { icon: 'palette', title: 'طراحی گرافیک و چاپ', desc: 'طراحی گرافیک، امور چاپ و تبلیغات و طراحی بنر' },
    { icon: 'gamepad', title: 'طراحی UI بازی', desc: 'رابط کاربری بازی‌های پلتفرمی و اینتراکتیو شهربازی' },
    { icon: 'globe', title: 'طراحی صفحات وب', desc: 'طراحی UI صفحات وب و راه‌اندازی سایت‌های فروشگاهی و شخصی' },
    { icon: 'camera', title: 'عکاسی و فتوگرافیک', desc: 'عکاسی، فتوگرافیک و هنرهای تجسمی' },
    { icon: 'brush', title: 'مشاوره‌ی برند و تبلیغات', desc: 'همکاری با مجموعه‌های مختلف در چاپ، تبلیغات و بنر' },
  ],
  timeline: [
    { icon: 'book', title: 'دبیر رشته‌های گرافیک، فتوگرافیک، عکاسی و هنر', place: 'آموزش و پرورش', desc: 'تدریس و تربیت هنرجویان در رشته‌های گرافیک، فتوگرافیک، عکاسی و هنر.' },
    { icon: 'gamepad', title: 'طراح UI بازی', place: 'شرکت بازی‌سازی', desc: 'طراحی رابط کاربری بازی‌های پلتفرمی و اینتراکتیو شهربازی.' },
    { icon: 'sparkles', title: 'همکاری در چاپ، تبلیغات و وب', place: 'مجموعه‌های مختلف', desc: 'امور چاپ و تبلیغات، طراحی بنر و راه‌اندازی انواع سایت فروشگاهی و شخصی.' },
  ],
  expertise_title: 'حوزه‌های تخصصی و علاقه‌مندی‌ها',
  timeline_title: 'سوابق شغلی و همکاری‌ها',
  contact_title: 'اطلاعات تماس',
  phones: ['09116403900', '09034064377'],
  email: 'a.j.firouzjah@gmail.com',
  contact_note: 'برای ارتباط سریع‌تر می‌توانید از فرم «ارتباط با مدیر سایت» در همین صفحه استفاده کنید؛ پیام شما در پنل مدیریت ثبت و پیگیری می‌شود.',
  platform_title: 'معرفی پلتفرم',
  platform_text: '«نَسَب بندپی» پلتفرم جامع ثبت، مدیریت و کاوش شجره‌نامه‌ی طوایف و روستاهای بندپی بابل است؛ ساخته‌شده با عشق به ریشه‌ها و برای نسل‌های آینده.',
  rights: 'تمامی حقوق برای امین جباری فیروزجاه محفوظ است',
  site_url: 'AminJabbary.ir',
  site_link: 'https://AminJabbary.ir',
  form_title: 'ارتباط با مدیر سایت',
  form_note: 'پرسش، پیشنهاد یا درخواست همکاری خود را از این فرم برای مدیر سایت بنویسید. برای پیگیری تیکتی و مشاهده‌ی تاریخچه‌ی گفتگو، از بخش پشتیبانی و تیکت‌ها استفاده کنید.',
};

function aboutContent() {
  const raw = getSetting('about_creator');
  if (!raw) return { ...ABOUT_DEFAULTS };
  try {
    const saved = JSON.parse(raw);
    return { ...ABOUT_DEFAULTS, ...(saved && typeof saved === 'object' ? saved : {}) };
  } catch {
    return { ...ABOUT_DEFAULTS };
  }
}

function sanitizeAbout(body) {
  const out = { ...ABOUT_DEFAULTS };
  const textKeys = ['kicker', 'name', 'role', 'lead', 'intro_title', 'intro_text', 'expertise_title', 'timeline_title', 'contact_title', 'contact_note', 'platform_title', 'platform_text', 'rights', 'site_url', 'site_link', 'form_title', 'form_note'];
  for (const k of textKeys) {
    if (k in body) out[k] = str(body[k], k === 'intro_text' || k === 'platform_text' ? 6000 : 600);
  }
  const list = (v, maxItems, maxLen) => (Array.isArray(v) ? v.slice(0, maxItems).map((x) => str(x, maxLen)).filter(Boolean) : []);
  if ('tags' in body) out.tags = list(body.tags, 30, 60);
  if ('phones' in body) out.phones = list(body.phones, 10, 30);
  if ('email' in body) out.email = str(body.email, 160);
  const icons = ['teach', 'palette', 'gamepad', 'globe', 'camera', 'brush', 'book', 'sparkles'];
  if ('expertise' in body) {
    out.expertise = (Array.isArray(body.expertise) ? body.expertise.slice(0, 20) : [])
      .map((x) => ({ icon: icons.includes(x && x.icon) ? x.icon : 'sparkles', title: str(x && x.title, 120), desc: str(x && x.desc, 400) }))
      .filter((x) => x.title);
  }
  if ('timeline' in body) {
    out.timeline = (Array.isArray(body.timeline) ? body.timeline.slice(0, 20) : [])
      .map((x) => ({ icon: icons.includes(x && x.icon) ? x.icon : 'book', title: str(x && x.title, 140), place: str(x && x.place, 120), desc: str(x && x.desc, 400) }))
      .filter((x) => x.title);
  }
  for (const k of ['logo_url', 'image_url']) {
    if (k in body) {
      const v = str(body[k], 300);
      out[k] = /^(\/api\/uploads\/[a-zA-Z0-9._-]+|https?:\/\/[^\s]+)$/.test(v) ? v : '';
    }
  }
  return out;
}

/* ---- tickets helpers (v1.24: strict per-user ticket scope) ---- */
const TICKET_CATEGORIES = [
  ['technical', 'فنی و نرم‌افزاری'],
  ['account', 'حساب کاربری و دسترسی'],
  ['genealogy', 'اطلاعات شجره‌نامه و اصلاح کارت'],
  ['content', 'محتوا و صفحات'],
  ['privacy', 'امنیت و حریم خصوصی'],
  ['report', 'گزارش خطا یا تخلف'],
  ['suggestion', 'پیشنهاد و انتقاد'],
  ['other', 'سایر موارد'],
];
const TICKET_DEPARTMENTS = [
  ['support', 'پشتیبانی فنی', 'مشکلات فنی، ورود، نمایش و خطاهای سامانه'],
  ['clans', 'مدیریت طوایف و اعضا', 'ثبت، ویرایش و تأیید اطلاعات طوایف و اعضا'],
  ['content', 'محتوا و روابط عمومی', 'صفحات معرفی، اخبار و اطلاعیه‌ها'],
  ['security', 'امنیت و حریم خصوصی', 'گزارش دسترسی غیرمجاز، حریم خصوصی و داده‌ها'],
  ['management', 'مدیریت کل', 'مسائل مدیریتی، پیشنهادها و شکایات'],
];
const TICKET_PRIORITIES = [['low', 'کم'], ['normal', 'عادی'], ['high', 'زیاد'], ['urgent', 'فوری']];
const TICKET_STATUSES = [['open', 'باز'], ['in_review', 'در حال بررسی'], ['closed', 'بسته']];
const TICKET_DEPT_LABELS = TICKET_DEPARTMENTS.map(([k, l]) => [k, l]);
const ticketLabel = (list, key) => (list.find((x) => x[0] === key) || [key, key])[1];

function ticketCanView(ctx, t) {
  if (!ctx || !t) return false;
  if (isTop(ctx)) return true;
  return t.created_by === ctx.user.id || t.recipient_user_id === ctx.user.id || t.assigned_to === ctx.user.id;
}

function ticketRecipientName(t) {
  if (t.recipient_type === 'department') return ticketLabel(TICKET_DEPT_LABELS, t.department);
  if (t.recipient_type === 'supervisor') {
    if (t.recipient_user_id) { const u = get('SELECT name FROM users WHERE id = ?', t.recipient_user_id); return u ? `سرپرست: ${u.name}` : 'سرپرست'; }
    return 'همه‌ی سرپرستان (مدیران کل)';
  }
  const u = t.recipient_user_id ? get('SELECT name FROM users WHERE id = ?', t.recipient_user_id) : null;
  return u ? `عضو: ${u.name}` : 'عضو';
}

function ticketOut(ctx, t, withMessages = false) {
  const creator = t.created_by ? get('SELECT name, email FROM users WHERE id = ?', t.created_by) : null;
  const assignee = t.assigned_to ? get('SELECT name FROM users WHERE id = ?', t.assigned_to) : null;
  const last = get('SELECT body, author_name, created_at FROM ticket_messages WHERE ticket_id = ? ORDER BY id DESC LIMIT 1', t.id);
  const out = {
    id: t.id,
    code: t.code || `TK-${String(t.id).padStart(6, '0')}`,
    subject: t.subject,
    category: t.category,
    category_label: ticketLabel(TICKET_CATEGORIES, t.category),
    department: t.department,
    department_label: ticketLabel(TICKET_DEPT_LABELS, t.department),
    recipient_type: t.recipient_type,
    recipient_user_id: t.recipient_user_id ?? null,
    recipient_name: ticketRecipientName(t),
    priority: t.priority,
    priority_label: ticketLabel(TICKET_PRIORITIES, t.priority),
    status: t.status,
    status_label: ticketLabel(TICKET_STATUSES, t.status),
    created_by: t.created_by ?? null,
    created_by_name: creator ? creator.name : (t.created_name || 'مهمان'),
    // v1.24 privacy: creator e-mail only for top levels (creator / super admin)
    created_email: isTop(ctx) ? (creator ? creator.email : (t.created_email || '')) : '',
    assigned_to: t.assigned_to ?? null,
    assigned_to_name: assignee ? assignee.name : null,
    messages_count: get('SELECT COUNT(*) AS c FROM ticket_messages WHERE ticket_id = ?', t.id).c,
    last_message: last ? { preview: String(last.body).slice(0, 140), author_name: last.author_name, created_at: last.created_at } : null,
    last_reply_at: t.last_reply_at,
    closed_at: t.closed_at,
    created_at: t.created_at,
    updated_at: t.updated_at,
    can_manage: can(ctx, 'tickets:manage'),
    can_reply: ticketCanView(ctx, t) && (t.status !== 'closed' || can(ctx, 'tickets:read') || t.created_by === ctx.user.id),
    is_creator: ctx ? t.created_by === ctx.user.id : false,
    is_recipient: ctx ? t.recipient_user_id === ctx.user.id : false,
  };
  if (withMessages) {
    out.messages = all('SELECT id, ticket_id, author_user_id, author_name, author_role, body, created_at FROM ticket_messages WHERE ticket_id = ? ORDER BY id ASC', t.id);
  }
  return out;
}

function addTicketSystemMessage(ticketId, actorName, body) {
  run("INSERT INTO ticket_messages (ticket_id, author_user_id, author_name, author_role, body) VALUES (?, NULL, ?, 'system', ?)", ticketId, actorName || 'سامانه', body);
}

route('GET', '/api/about', async (_params, { ctx }) => {
  // v1.24: the creator page/data is only available to creator (سازنده) and super admin (مدیر کل)
  requireTop(ctx, 'صفحه‌ی «درباره سازنده» فقط برای مدیر کل و سازنده قابل دسترسی است.');
  return { about: aboutContent() };
});

route('PUT', '/api/about', async (_params, { req, ctx, ip }) => {
  requireTop(ctx, 'ویرایش «درباره سازنده» فقط برای مدیر کل و سازنده مجاز است.');
  const body = await readBody(req);
  const src = body && body.about && typeof body.about === 'object' ? body.about : body || {};
  const next = sanitizeAbout(src);
  setSetting('about_creator', JSON.stringify(next));
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'about.update', entity: 'settings', entityId: 'about_creator', detail: { fields: Object.keys(src) }, ip });
  return { ok: true, about: next };
});

const UPLOAD_TYPES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' };

route('POST', '/api/uploads', async (_params, { req, ctx, ip }) => {
  requirePerm(ctx, 'content:manage');
  if (!rateLimit(`upload:${ip}`, 30, 60_000)) throw new HttpError(429, 'تعداد بارگذاری‌ها بیش از حد مجاز است.', 'rate_limited');
  const body = await readBody(req);
  const dataUrl = String(body.data_url || '');
  const m = /^data:image\/(png|jpe?g|webp|svg\+xml);base64,([A-Za-z0-9+/=\s]+)$/.exec(dataUrl);
  if (!m) throw bad('فقط تصویر PNG، JPG، WebP یا SVG قابل بارگذاری است.');
  const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
  if (!buf.length) throw bad('فایل تصویر خالی است.');
  if (buf.length > 2 * 1024 * 1024) throw bad('حجم تصویر نباید بیشتر از ۲ مگابایت باشد.');
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1] === 'svg+xml' ? 'svg' : m[1];
  const name = `up-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  uploadWrite(name, buf);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'upload.image', entity: 'upload', entityId: name, detail: { size: buf.length, ext }, ip });
  return { ok: true, url: `/api/uploads/${name}`, size: buf.length };
});

route('GET', '/api/uploads/:file', async (params, { res }) => {
  const name = String(params.file || '');
  if (!/^[a-zA-Z0-9._-]+$/.test(name) || name.includes('..')) throw notFound('فایل پیدا نشد.');
  if (!uploadExists(name)) throw notFound('فایل پیدا نشد.');
  const ext = path.extname(name).slice(1).toLowerCase();
  const type = UPLOAD_TYPES[ext] || 'application/octet-stream';
  const buf = uploadRead(name);
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'public, max-age=3600', 'X-Content-Type-Options': 'nosniff', 'Content-Length': buf.length });
  res.end(buf);
  return undefined;
});

function activeUserData() {
  const users = all(
    `SELECT u.id, u.name, u.email, u.phone_enc, u.last_login_at, u.created_at, u.status,
       (SELECT COUNT(*) FROM audit_logs a WHERE a.user_id = u.id) AS actions,
       (SELECT MAX(a.created_at) FROM audit_logs a WHERE a.user_id = u.id) AS last_action_at
     FROM users u WHERE u.status = 'active' ORDER BY u.id`,
  );
  const roleRows = all("SELECT ur.user_id, r.key, r.name AS role_name, ur.clan_id FROM user_roles ur JOIN roles r ON r.id = ur.role_id ORDER BY r.id");
  const managerRows = all('SELECT cm.user_id, c.id AS clan_id, c.name AS clan_name, c.village FROM clan_managers cm JOIN clans c ON c.id = cm.clan_id ORDER BY c.id');
  const clansWithManagers = [];
  const byClan = new Map();
  for (const m of managerRows) {
    if (!byClan.has(m.clan_id)) {
      const item = { id: m.clan_id, name: m.clan_name, village: m.village, managers: [] };
      byClan.set(m.clan_id, item);
      clansWithManagers.push(item);
    }
    const owner = users.find((x) => x.id === m.user_id);
    if (owner) byClan.get(m.clan_id).managers.push({ id: owner.id, name: owner.name });
  }
  const list = users.map((u) => {
    const roles = roleRows.filter((r) => r.user_id === u.id).map((r) => ({ key: r.key, name: r.role_name, clan_id: r.clan_id }));
    const managed = managerRows.filter((m) => m.user_id === u.id).map((m) => ({ id: m.clan_id, name: m.clan_name }));
    return {
      id: u.id,
      name: u.name,
      email: u.email,
      phone: u.phone_enc ? decryptField(u.phone_enc) : '',
      roles,
      managed_clans: managed,
      managed_count: managed.length,
      actions: Number(u.actions || 0),
      last_login_at: u.last_login_at,
      last_action_at: u.last_action_at,
      created_at: u.created_at,
      logged_in: Boolean(u.last_login_at),
    };
  });
  const ranked = [...list].sort((a, b) => b.actions - a.actions || String(b.last_login_at || '').localeCompare(String(a.last_login_at || '')) || a.id - b.id);
  return { list, ranked, clansWithManagers };
}

route('GET', '/api/active-users', async (_params, { ctx }) => {
  // v1.24 privacy: user activity details require login; phone/email/actions only for creator, super admin & security team
  requireAuth(ctx);
  const { list, ranked, clansWithManagers } = activeUserData();
  const loggedIn = list.filter((u) => u.logged_in);
  const detailed = canPrivacy(ctx);
  const shape = (u, rank) =>
    detailed
      ? { ...u, rank }
      : { id: u.id, name: u.name, roles: u.roles, managed_clans: u.managed_clans, managed_count: u.managed_count, logged_in: u.logged_in, rank };
  return {
    detailed,
    stats: {
      total_users: list.length,
      logged_in_count: loggedIn.length,
      managed_clans_count: clansWithManagers.length,
      total_clans: get('SELECT COUNT(*) AS c FROM clans').c,
      ...(detailed ? { total_actions: list.reduce((s, u) => s + u.actions, 0) } : {}),
    },
    most_active: ranked[0] ? shape(ranked[0], 1) : null,
    users: ranked.map((u, i) => shape(u, i + 1)),
    managed_clans: clansWithManagers,
  };
});

route('GET', '/api/active-users/:id', async (params, { ctx }) => {
  requireAuth(ctx);
  const id = toInt(params.id);
  const { list, ranked, clansWithManagers } = activeUserData();
  const found = list.find((u) => u.id === id);
  if (!found) throw notFound('کاربر پیدا نشد.');
  const rank = ranked.findIndex((u) => u.id === id) + 1;
  const managed = clansWithManagers.filter((c) => c.managers.some((m) => m.id === id));
  const detailed = canPrivacy(ctx) || ctx.user.id === id;
  if (!detailed) {
    return {
      detailed: false,
      user: { id: found.id, name: found.name, roles: found.roles, managed_clans: found.managed_clans, managed_count: found.managed_count, logged_in: found.logged_in, rank, is_most_active: rank === 1 },
      recent_actions: [],
      managed_clans: managed,
    };
  }
  const recent = all('SELECT action, entity, created_at FROM audit_logs WHERE user_id = ? ORDER BY id DESC LIMIT 12', id);
  return { detailed: true, user: { ...found, rank, is_most_active: rank === 1 }, recent_actions: recent, managed_clans: managed };
});

route('GET', '/api/tickets/meta', async (_params, { ctx }) => {
  // v1.24 privacy: the list of all users/roles is only exposed to ticket managers (top levels)
  const canManage = Boolean(ctx && can(ctx, 'tickets:manage'));
  const supervisors = canManage
    ? all("SELECT u.id, u.name FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id WHERE r.key IN ('super_admin','creator') AND ur.clan_id IS NULL AND u.status = 'active' GROUP BY u.id ORDER BY u.name")
    : [];
  const members = canManage
    ? all("SELECT u.id, u.name, GROUP_CONCAT(DISTINCT r.name) AS roles FROM users u LEFT JOIN user_roles ur ON ur.user_id = u.id LEFT JOIN roles r ON r.id = ur.role_id WHERE u.status = 'active' GROUP BY u.id ORDER BY u.id")
    : [];
  return {
    categories: TICKET_CATEGORIES.map(([key, label]) => ({ key, label })),
    departments: TICKET_DEPARTMENTS.map(([key, label, description]) => ({ key, label, description })),
    priorities: TICKET_PRIORITIES.map(([key, label]) => ({ key, label })),
    statuses: TICKET_STATUSES.map(([key, label]) => ({ key, label })),
    recipients: {
      supervisors: supervisors.map((s) => ({ id: s.id, name: s.name })),
      members: members.map((m) => ({ id: m.id, name: m.name, roles: m.roles ? String(m.roles).split(',') : [] })),
    },
  };
});

route('GET', '/api/tickets', async (_params, { url, ctx }) => {
  requireAuth(ctx);
  const q = str(url.searchParams.get('q'), 80);
  const status = str(url.searchParams.get('status'), 20);
  const priority = str(url.searchParams.get('priority'), 20);
  const category = str(url.searchParams.get('category'), 30);
  const department = str(url.searchParams.get('department'), 30);
  const scope = str(url.searchParams.get('scope'), 20) || 'all';
  const page = clampInt(url.searchParams.get('page'), 1, 100000, 1);
  const limit = clampInt(url.searchParams.get('limit'), 1, 100, 20);
  const where = [];
  const args = [];
  if (status) { where.push('t.status = ?'); args.push(status); }
  if (priority) { where.push('t.priority = ?'); args.push(priority); }
  if (category) { where.push('t.category = ?'); args.push(category); }
  if (department) { where.push('t.department = ?'); args.push(department); }
  if (q) { where.push('(t.subject LIKE ? OR t.code LIKE ? OR t.created_name LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (scope === 'mine') { where.push('t.created_by = ?'); args.push(ctx.user.id); }
  else if (scope === 'inbox') { where.push('(t.recipient_user_id = ? OR t.assigned_to = ?)'); args.push(ctx.user.id, ctx.user.id); }
  const rows = all(
    `SELECT t.* FROM tickets t ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
     ORDER BY CASE t.status WHEN 'open' THEN 0 WHEN 'in_review' THEN 1 ELSE 2 END,
       CASE t.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,
       COALESCE(t.last_reply_at, t.updated_at, t.created_at) DESC, t.id DESC`,
    ...args,
  );
  const visible = rows.filter((t) => ticketCanView(ctx, t));
  const total = visible.length;
  const items = visible.slice((page - 1) * limit, page * limit).map((t) => ticketOut(ctx, t));
  return { items, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) }, staff: can(ctx, 'tickets:read') };
});

route('GET', '/api/tickets/stats', async (_params, { ctx }) => {
  requireAuth(ctx);
  const rows = all('SELECT t.* FROM tickets t').filter((t) => ticketCanView(ctx, t));
  const by_status = {};
  const by_priority = {};
  const by_category = {};
  for (const t of rows) {
    by_status[t.status] = (by_status[t.status] || 0) + 1;
    by_priority[t.priority] = (by_priority[t.priority] || 0) + 1;
    by_category[t.category] = (by_category[t.category] || 0) + 1;
  }
  return {
    total: rows.length,
    by_status,
    by_priority,
    by_category,
    mine: rows.filter((t) => t.created_by === ctx.user.id).length,
    inbox: rows.filter((t) => t.recipient_user_id === ctx.user.id || t.assigned_to === ctx.user.id).length,
  };
});

route('POST', '/api/tickets', async (_params, { req, ctx, ip }) => {
  requireAuth(ctx);
  if (!rateLimit(`ticket:${ip}`, 20, 60_000)) throw new HttpError(429, 'تعداد تیکت‌های ارسالی بیش از حد مجاز است.', 'rate_limited');
  const body = await readBody(req);
  const subject = str(body.subject, 160);
  const text = str(body.message, 4000);
  if (subject.length < 3) throw bad('موضوع تیکت را وارد کنید (حداقل ۳ نویسه).');
  if (text.length < 5) throw bad('متن تیکت را وارد کنید (حداقل ۵ نویسه).');
  const category = TICKET_CATEGORIES.some(([k]) => k === str(body.category, 30)) ? str(body.category, 30) : 'other';
  const priority = TICKET_PRIORITIES.some(([k]) => k === str(body.priority, 20)) ? str(body.priority, 20) : 'normal';
  const recipientType = ['department', 'supervisor', 'member'].includes(str(body.recipient_type, 20)) ? str(body.recipient_type, 20) : 'department';
  const department = TICKET_DEPARTMENTS.some(([k]) => k === str(body.department, 30)) ? str(body.department, 30) : 'support';
  let recipientUserId = null;
  if (recipientType === 'member') {
    recipientUserId = toInt(body.recipient_user_id);
    if (!recipientUserId) throw bad('گیرنده‌ی تیکت (عضو) را انتخاب کنید.');
    if (!get("SELECT id FROM users WHERE id = ? AND status = 'active'", recipientUserId)) throw bad('عضو انتخاب‌شده معتبر نیست.');
    if (recipientUserId === ctx.user.id) throw bad('نمی‌توانید تیکت را به خودتان ارسال کنید.');
  } else if (recipientType === 'supervisor') {
    recipientUserId = toInt(body.recipient_user_id);
    if (recipientUserId && !get("SELECT u.id FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id WHERE u.id = ? AND r.key = 'super_admin' AND ur.clan_id IS NULL AND u.status = 'active' LIMIT 1", recipientUserId)) {
      throw bad('سرپرست انتخاب‌شده معتبر نیست.');
    }
  }
  let ticketId = 0;
  tx(() => {
    const r = run(
      "INSERT INTO tickets (subject, category, department, recipient_type, recipient_user_id, priority, status, created_by, created_name, created_email, last_reply_at, last_reply_by) VALUES (?, ?, ?, ?, ?, ?, 'open', ?, ?, ?, datetime('now'), ?)",
      subject, category, department, recipientType, recipientUserId, priority, ctx.user.id, ctx.user.name, ctx.user.email, ctx.user.id,
    );
    ticketId = r.lastInsertRowid;
    run('UPDATE tickets SET code = ? WHERE id = ?', `TK-${String(ticketId).padStart(6, '0')}`, ticketId);
    run("INSERT INTO ticket_messages (ticket_id, author_user_id, author_name, author_role, body) VALUES (?, ?, ?, 'creator', ?)", ticketId, ctx.user.id, ctx.user.name, text);
    const created = get('SELECT * FROM tickets WHERE id = ?', ticketId);
    addTicketSystemMessage(ticketId, 'سامانه', `تیکت ثبت شد و به «${ticketRecipientName(created)}» ارجاع داده شد.`);
  });
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'ticket.create', entity: 'ticket', entityId: ticketId, detail: { subject, category, priority, recipientType }, ip });
  return { ok: true, ticket: ticketOut(ctx, get('SELECT * FROM tickets WHERE id = ?', ticketId), true) };
});

route('GET', '/api/tickets/:id', async (params, { ctx }) => {
  requireAuth(ctx);
  const t = get('SELECT * FROM tickets WHERE id = ?', toInt(params.id));
  if (!t) throw notFound('تیکت پیدا نشد.');
  if (!ticketCanView(ctx, t)) throw forbidden('به این تیکت دسترسی ندارید.');
  return { ticket: ticketOut(ctx, t, true) };
});

route('POST', '/api/tickets/:id/messages', async (params, { req, ctx, ip }) => {
  requireAuth(ctx);
  const t = get('SELECT * FROM tickets WHERE id = ?', toInt(params.id));
  if (!t) throw notFound('تیکت پیدا نشد.');
  if (!ticketCanView(ctx, t)) throw forbidden('به این تیکت دسترسی ندارید.');
  const body = await readBody(req);
  const text = str(body.body, 4000);
  if (text.length < 2) throw bad('متن پیام را وارد کنید.');
  const isCreator = t.created_by === ctx.user.id;
  const staff = can(ctx, 'tickets:read');
  if (t.status === 'closed' && !staff && !isCreator) throw bad('این تیکت بسته شده است.');
  const role = isCreator ? 'creator' : 'staff';
  let newStatus = t.status;
  let sysMsg = '';
  if (isCreator && t.status === 'closed') { newStatus = 'open'; sysMsg = 'تیکت توسط فرستنده بازگشایی شد.'; }
  else if (!isCreator && t.status !== 'in_review') {
    newStatus = 'in_review';
    sysMsg = t.status === 'open' ? 'وضعیت تیکت به «در حال بررسی» تغییر یافت.' : 'تیکت با پاسخ کارشناس بازگشایی شد و در حال بررسی است.';
  }
  tx(() => {
    run('INSERT INTO ticket_messages (ticket_id, author_user_id, author_name, author_role, body) VALUES (?, ?, ?, ?, ?)', t.id, ctx.user.id, ctx.user.name, role, text);
    if (sysMsg) addTicketSystemMessage(t.id, ctx.user.name, sysMsg);
    run("UPDATE tickets SET status = ?, last_reply_at = datetime('now'), last_reply_by = ?, updated_at = datetime('now'), closed_at = CASE WHEN ? = 'closed' THEN closed_at ELSE NULL END WHERE id = ?", newStatus, ctx.user.id, newStatus, t.id);
  });
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'ticket.reply', entity: 'ticket', entityId: t.id, detail: { role, status: newStatus }, ip });
  return { ok: true, ticket: ticketOut(ctx, get('SELECT * FROM tickets WHERE id = ?', t.id), true) };
});

route('PATCH', '/api/tickets/:id', async (params, { req, ctx, ip }) => {
  requireAuth(ctx);
  const t = get('SELECT * FROM tickets WHERE id = ?', toInt(params.id));
  if (!t) throw notFound('تیکت پیدا نشد.');
  if (!ticketCanView(ctx, t)) throw forbidden('به این تیکت دسترسی ندارید.');
  const body = await readBody(req);
  const isCreator = t.created_by === ctx.user.id;
  const staff = can(ctx, 'tickets:read');
  const manager = can(ctx, 'tickets:manage');
  const sets = [];
  const vals = [];
  const events = [];
  if ('status' in body) {
    const st = str(body.status, 20);
    if (!TICKET_STATUSES.some(([k]) => k === st)) throw bad('وضعیت تیکت نامعتبر است.');
    if (st !== t.status) {
      const creatorAllowed = isCreator && (st === 'closed' || (st === 'open' && t.status === 'closed'));
      if (!staff && !creatorAllowed) throw forbidden('تغییر این وضعیت مجاز نیست.');
      sets.push('status = ?'); vals.push(st);
      sets.push(st === 'closed' ? "closed_at = datetime('now')" : 'closed_at = NULL');
      events.push(`وضعیت تیکت از «${ticketLabel(TICKET_STATUSES, t.status)}» به «${ticketLabel(TICKET_STATUSES, st)}» تغییر یافت.`);
    }
  }
  if ('priority' in body) {
    const pr = str(body.priority, 20);
    if (!TICKET_PRIORITIES.some(([k]) => k === pr)) throw bad('اولویت تیکت نامعتبر است.');
    if (pr !== t.priority) {
      if (!staff && !isCreator) throw forbidden('تغییر اولویت مجاز نیست.');
      sets.push('priority = ?'); vals.push(pr);
      events.push(`اولویت تیکت به «${ticketLabel(TICKET_PRIORITIES, pr)}» تغییر یافت.`);
    }
  }
  if ('category' in body) {
    const cat = str(body.category, 30);
    if (!TICKET_CATEGORIES.some(([k]) => k === cat)) throw bad('دسته‌بندی تیکت نامعتبر است.');
    if (!staff) throw forbidden('تغییر دسته‌بندی مجاز نیست.');
    if (cat !== t.category) { sets.push('category = ?'); vals.push(cat); events.push(`دسته‌بندی تیکت به «${ticketLabel(TICKET_CATEGORIES, cat)}» تغییر یافت.`); }
  }
  if ('department' in body) {
    const dep = str(body.department, 30);
    if (!TICKET_DEPARTMENTS.some(([k]) => k === dep)) throw bad('بخش مقصد نامعتبر است.');
    if (!staff) throw forbidden('تغییر بخش مقصد مجاز نیست.');
    if (dep !== t.department) { sets.push('department = ?'); vals.push(dep); events.push(`بخش مقصد تیکت به «${ticketLabel(TICKET_DEPT_LABELS, dep)}» تغییر یافت.`); }
  }
  if ('assigned_to' in body) {
    if (!manager) throw forbidden('سپردن تیکت به کارشناس فقط توسط مدیر تیکت‌ها مجاز است.');
    const aid = body.assigned_to ? toInt(body.assigned_to) : null;
    if (aid) {
      const u = get("SELECT id, name FROM users WHERE id = ? AND status = 'active'", aid);
      if (!u) throw bad('کارشناس انتخاب‌شده معتبر نیست.');
      if (aid !== t.assigned_to) { sets.push('assigned_to = ?'); vals.push(aid); events.push(`مسئول پیگیری تیکت به «${u.name}» سپرده شد.`); }
    } else if (t.assigned_to) { sets.push('assigned_to = NULL'); events.push('مسئول پیگیری تیکت برداشته شد.'); }
  }
  if ('recipient_type' in body || 'recipient_user_id' in body) {
    if (!manager && !isCreator) throw forbidden('تغییر گیرنده‌ی تیکت مجاز نیست.');
    const rt = ['department', 'supervisor', 'member'].includes(str(body.recipient_type, 20)) ? str(body.recipient_type, 20) : t.recipient_type;
    const ru = 'recipient_user_id' in body ? (body.recipient_user_id ? toInt(body.recipient_user_id) : null) : t.recipient_user_id;
    if (rt === 'member' && !ru) throw bad('عضو گیرنده را انتخاب کنید.');
    if (rt === 'member' && ru && !get("SELECT id FROM users WHERE id = ? AND status = 'active'", ru)) throw bad('عضو انتخاب‌شده معتبر نیست.');
    sets.push('recipient_type = ?'); vals.push(rt);
    sets.push('recipient_user_id = ?'); vals.push(rt === 'department' ? null : ru);
    const nextName = ticketRecipientName({ recipient_type: rt, recipient_user_id: rt === 'department' ? null : ru, department: t.department });
    if (rt !== t.recipient_type || (ru ?? null) !== (t.recipient_user_id ?? null)) events.push(`گیرنده‌ی تیکت به «${nextName}» تغییر یافت.`);
  }
  if (sets.length) {
    sets.push("updated_at = datetime('now')");
    tx(() => {
      run(`UPDATE tickets SET ${sets.join(', ')} WHERE id = ?`, ...vals, t.id);
      for (const ev of events) addTicketSystemMessage(t.id, ctx.user.name, ev);
    });
  }
  if (sets.length) audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'ticket.update', entity: 'ticket', entityId: t.id, detail: { fields: Object.keys(body) }, ip });
  return { ok: true, ticket: ticketOut(ctx, get('SELECT * FROM tickets WHERE id = ?', t.id), true) };
});

route('POST', '/api/contact-messages', async (_params, { req, ip }) => {
  if (!rateLimit(`contact:${ip}`, 10, 60_000)) throw new HttpError(429, 'تعداد پیام‌های ارسالی بیش از حد مجاز است.', 'rate_limited');
  const body = await readBody(req);
  const name = str(body.name, 120);
  const email = str(body.email, 160);
  const phone = str(body.phone, 40);
  const subject = str(body.subject, 160) || 'پیام از فرم تماس';
  const message = str(body.message, 4000);
  if (name.length < 2) throw bad('نام و نام خانوادگی را وارد کنید.');
  if (!isEmail(email)) throw bad('نشانی ایمیل معتبر وارد کنید.');
  if (message.length < 5) throw bad('متن پیام را وارد کنید (حداقل ۵ نویسه).');
  if (phone && !/^[0-9+\-\s]{6,20}$/.test(phone)) throw bad('شماره تماس معتبر وارد کنید.');
  const r = run('INSERT INTO contact_messages (name, email, phone, subject, message) VALUES (?, ?, ?, ?, ?)', name, email, phone, subject, message);
  audit({ userId: null, actor: email, action: 'contact.message', entity: 'contact_message', entityId: r.lastInsertRowid, detail: { subject }, ip });
  return { ok: true, id: r.lastInsertRowid, message: 'پیام شما با موفقیت برای مدیر سایت ثبت شد؛ به‌زودی پاسخ داده می‌شود.' };
});

route('GET', '/api/contact-messages', async (_params, { ctx }) => {
  requireTop(ctx, 'پیام‌های تماس فقط برای مدیر کل و سازنده قابل مشاهده است.');
  const rows = all('SELECT * FROM contact_messages ORDER BY id DESC LIMIT 300');
  return { items: rows, new_count: rows.filter((r) => r.status === 'new').length };
});

route('PATCH', '/api/contact-messages/:id', async (params, { req, ctx, ip }) => {
  requireTop(ctx, 'مدیریت پیام‌های تماس فقط برای مدیر کل و سازنده مجاز است.');
  const row = get('SELECT * FROM contact_messages WHERE id = ?', toInt(params.id));
  if (!row) throw notFound('پیام پیدا نشد.');
  const body = await readBody(req);
  const st = str(body.status, 20);
  if (!['new', 'read', 'replied'].includes(st)) throw bad('وضعیت پیام نامعتبر است.');
  run('UPDATE contact_messages SET status = ? WHERE id = ?', st, row.id);
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'contact.update', entity: 'contact_message', entityId: row.id, detail: { status: st }, ip });
  return { ok: true };
});

/* ====================================================================== */
/*  v1.24: visits, privacy reports & SMS/login settings                    */
/* ====================================================================== */

route('POST', '/api/visits', async (_params, { req, ctx, ip }) => {
  requireAuth(ctx);
  const body = await readBody(req);
  const path = str(body.path, 300);
  if (!path || !path.startsWith('/') || path.startsWith('//') || path.length > 300) throw bad('مسیر نامعتبر است.');
  run('INSERT INTO visits (user_id, method, path, target_type, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)', ctx.user.id, 'PAGE', path, 'page', ip, String(req.headers['user-agent'] || '').slice(0, 200));
  return { ok: true };
});

route('GET', '/api/privacy/users', async (_params, { ctx }) => {
  requirePrivacy(ctx);
  // compact list for the visits filter (id + name + email only)
  return { items: all('SELECT id, name, email FROM users ORDER BY name COLLATE NOCASE LIMIT 500') };
});

route('GET', '/api/privacy/summary', async (_params, { ctx }) => {
  requirePrivacy(ctx);
  return {
    total_visits: get('SELECT COUNT(*) AS c FROM visits').c,
    total_member_views: get('SELECT COUNT(*) AS c FROM member_views').c,
    unique_viewers: get('SELECT COUNT(DISTINCT viewer_user_id) AS c FROM member_views').c,
    viewed_members: get('SELECT COUNT(DISTINCT member_id) AS c FROM member_views').c,
    top_viewed: all(
      `SELECT mv.member_id, m.first_name || ' ' || m.last_name AS member_name, c.name AS clan_name, COUNT(*) AS views
       FROM member_views mv LEFT JOIN members m ON m.id = mv.member_id LEFT JOIN clans c ON c.id = m.clan_id
       GROUP BY mv.member_id ORDER BY views DESC, mv.member_id DESC LIMIT 10`,
    ),
  };
});

route('GET', '/api/privacy/member-views', async (_params, { url, ctx }) => {
  requirePrivacy(ctx);
  const page = clampInt(url.searchParams.get('page'), 1, 100000, 1);
  const limit = clampInt(url.searchParams.get('limit'), 1, 200, 50);
  const viewer = toInt(url.searchParams.get('viewer'));
  const member = toInt(url.searchParams.get('member'));
  const where = [];
  const args = [];
  if (viewer) { where.push('mv.viewer_user_id = ?'); args.push(viewer); }
  if (member) { where.push('mv.member_id = ?'); args.push(member); }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = get(`SELECT COUNT(*) AS c FROM member_views mv ${whereSql}`, ...args).c;
  const items = all(
    `SELECT mv.id, mv.viewer_user_id, u.name AS viewer_name, u.email AS viewer_email,
       mv.member_id, m.first_name || ' ' || m.last_name AS member_name, m.is_demo AS member_is_demo, c.name AS clan_name,
       mv.context, mv.ip, mv.created_at
     FROM member_views mv
     LEFT JOIN users u ON u.id = mv.viewer_user_id
     LEFT JOIN members m ON m.id = mv.member_id
     LEFT JOIN clans c ON c.id = m.clan_id
     ${whereSql} ORDER BY mv.id DESC LIMIT ? OFFSET ?`,
    ...args,
    limit,
    (page - 1) * limit,
  );
  return { items, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } };
});

route('GET', '/api/privacy/visits', async (_params, { url, ctx }) => {
  requirePrivacy(ctx);
  const page = clampInt(url.searchParams.get('page'), 1, 100000, 1);
  const limit = clampInt(url.searchParams.get('limit'), 1, 200, 60);
  const userId = toInt(url.searchParams.get('user'));
  const q = str(url.searchParams.get('q'), 120);
  const where = [];
  const args = [];
  if (userId) { where.push('v.user_id = ?'); args.push(userId); }
  if (q) { where.push('(v.path LIKE ? OR v.method LIKE ? OR v.ip LIKE ?)'); args.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  const whereSql = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = get(`SELECT COUNT(*) AS c FROM visits v ${whereSql}`, ...args).c;
  const items = all(
    `SELECT v.id, v.user_id, u.name AS user_name, u.email AS user_email, v.method, v.path, v.target_type, v.target_id, v.ip, v.user_agent, v.created_at
     FROM visits v LEFT JOIN users u ON u.id = v.user_id ${whereSql} ORDER BY v.id DESC LIMIT ? OFFSET ?`,
    ...args,
    limit,
    (page - 1) * limit,
  );
  return { items, pagination: { page, limit, total, pages: Math.max(1, Math.ceil(total / limit)) } };
});

function smsSettingsOut() {
  return {
    webhook_url: getSetting('sms_webhook_url', ''),
    sender: getSetting('sms_sender', ''),
    api_key_set: Boolean(getSetting('sms_api_key_enc', '')),
    otp_ttl: Number(getSetting('otp_ttl', String(OTP_TTL_SECONDS))) || OTP_TTL_SECONDS,
    // stored value (what the top-level admin toggled in the panel); the effective mode is otpDebugEnabled()
    otp_debug: getSetting('otp_debug', '0') === '1',
    otp_debug_active: otpDebugEnabled(),
    env_webhook: Boolean(envGet('NASAB_SMS_WEBHOOK_URL') || SMS_WEBHOOK_URL),
    debug_env: envGet('NASAB_OTP_DEBUG') === '1',
    google_enabled: GOOGLE_ENABLED,
  };
}

route('GET', '/api/settings/sms', async (_params, { ctx }) => {
  requireTop(ctx, 'تنظیمات ورود و پنل پیامکی فقط برای مدیر کل و سازنده قابل دسترسی است.');
  return { settings: smsSettingsOut() };
});

route('PUT', '/api/settings/sms', async (_params, { req, ctx, ip }) => {
  requireTop(ctx, 'تغییر تنظیمات ورود و پنل پیامکی فقط برای مدیر کل و سازنده مجاز است.');
  const body = await readBody(req);
  if ('webhook_url' in body) {
    const url = str(body.webhook_url, 400);
    if (url && !/^https?:\/\/[^\s]+$/i.test(url)) throw bad('آدرس وب‌هوک پیامک معتبر نیست (باید با http یا https شروع شود).');
    setSetting('sms_webhook_url', url);
  }
  if ('sender' in body) setSetting('sms_sender', str(body.sender, 60));
  if ('api_key' in body) {
    const key = str(body.api_key, 300);
    if (key) setSetting('sms_api_key_enc', encryptField(key));
  }
  if (body.clear_api_key === true) setSetting('sms_api_key_enc', '');
  if ('otp_ttl' in body) {
    const ttl = clampInt(body.otp_ttl, 60, 1800, OTP_TTL_SECONDS);
    setSetting('otp_ttl', String(ttl));
  }
  if ('otp_debug' in body) setSetting('otp_debug', body.otp_debug ? '1' : '0');
  audit({ userId: ctx.user.id, actor: ctx.user.email, action: 'settings.sms_update', entity: 'settings', entityId: 'sms', detail: { fields: Object.keys(body).filter((k) => k !== 'api_key') }, ip });
  return { ok: true, settings: smsSettingsOut() };
});

/* ====================================================================== */
/*  HTTP server                                                            */
/* ====================================================================== */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

// v1.21: cache the gzipped copy of static files (keyed by mtime) so repeated loads don't re-gzip.
const gzCache = new Map();
function gzipCached(file, mtimeMs, buf) {
  const hit = gzCache.get(file);
  if (hit && hit.mtimeMs === mtimeMs) return hit.gz;
  const gz = zlib.gzipSync(buf, { level: 6 });
  gzCache.set(file, { mtimeMs, gz });
  return gz;
}

function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  let file = path.normalize(path.join(DIST_DIR, rel));
  if (!file.startsWith(DIST_DIR)) {
    res.writeHead(403);
    return res.end('Forbidden');
  }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    const ext = path.extname(rel);
    if (ext && ext !== '.html') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    file = path.join(DIST_DIR, 'index.html');
  }
  if (!fs.existsSync(file)) {
    res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end('<html lang="fa" dir="rtl"><body style="font-family:Tahoma;padding:40px;background:#0b1224;color:#eee"><h2>پلتفرم هنوز ساخته نشده است</h2><p>ابتدا در پوشه‌ی پروژه دستور <code>npm run build</code> را اجرا کنید یا از <code>start-platform.bat</code> استفاده کنید.</p></body></html>');
  }
  const ext = path.extname(file).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  const headers = {
    'Content-Type': type,
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  };
  if (ext === '.html') {
    headers['Content-Security-Policy'] =
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; worker-src 'self' blob:; frame-ancestors 'self'";
    headers['Cache-Control'] = 'no-store, max-age=0';
  } else {
    headers['Cache-Control'] = 'public, max-age=3600';
  }
  const buf = fs.readFileSync(file);
  if (/\b(gzip|br)\b/.test(String(req.headers['accept-encoding'] || '')) && ['.html', '.js', '.css', '.svg'].includes(ext)) {
    const gz = gzipCached(file, fs.statSync(file).mtimeMs, buf);
    res.writeHead(200, { ...headers, 'Content-Encoding': 'gzip', 'Content-Length': gz.length });
    return res.end(gz);
  }
  res.writeHead(200, { ...headers, 'Content-Length': buf.length });
  return res.end(buf);
}

export async function handleRequest(req, res) {
  const ip = clientIp(req);
  let url;
  try {
    url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  } catch {
    res.writeHead(400);
    return res.end('Bad request');
  }
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
    res.setHeader('Vary', 'Origin');
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    return res.end();
  }

  const pathname = decodeURIComponent(url.pathname);
  if (!pathname.startsWith('/api/')) {
    if (IS_WORKER) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Not found');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      return res.end('Method not allowed');
    }
    return serveStatic(req, res, pathname);
  }

  try {
    if (!rateLimit(`api:${ip}`, 1200, 60_000)) throw new HttpError(429, 'تعداد درخواست‌ها بیش از حد مجاز است.', 'rate_limited');
    const ctxBase = authContext(req);
    const ctx = ctxBase ? { ...ctxBase, ip } : null;
    // v1.24: log every authenticated access (who visited what, when, from which IP)
    if (ctx) logVisit(ctx, req.method, pathname, ip, String(req.headers['user-agent'] || ''));
    let matched = null;
    let params = {};
    for (const r of routes) {
      if (r.method !== req.method) continue;
      const m = r.regex.exec(pathname);
      if (m) {
        matched = r;
        params = m.groups || {};
        break;
      }
    }
    if (!matched) throw notFound('مسیر API پیدا نشد.');
    const result = await matched.handler(params, { req, res, url, ctx, ip });
    if (result !== undefined && !res.writableEnded) json(res, 200, result);
  } catch (err) {
    if (res.writableEnded) return;
    if (err instanceof HttpError) {
      json(res, err.status, { error: { code: err.code, message: err.message } });
    } else {
      console.error('[api-error]', req.method, pathname, err);
      json(res, 500, { error: { code: 'internal_error', message: 'خطای داخلی سرور رخ داد.' } });
    }
  }
}

if (!IS_WORKER) {
const server = http.createServer(handleRequest);

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  ┌──────────────────────────────────────────────────────────┐');
  console.log('  │        نَسَب بندپی — پلتفرم جامع طوایف بندپی             │');
  console.log('  └──────────────────────────────────────────────────────────┘');
  console.log(`  ➜  نشانی پلتفرم:      http://localhost:${PORT}`);
  console.log(`  ➜  سلامت API:         http://localhost:${PORT}/api/health`);
  console.log(`  ➜  زمان راه‌اندازی:    ${Date.now() - serverStart} میلی‌ثانیه (پایگاه‌داده: ${bootMs} م‌ث)`);
  console.log('  ➜  روش‌های ورود:      ایمیل و گذرواژه، شماره موبایل (کد تأیید)، گوگل');
  console.log(`  ➜  داده‌ی نمونه:      ${seededNow ? 'به‌تازگی ساخته شد' : 'موجود است'} (۱۲۰ طایفه)`);
  console.log('  ➜  گذرواژه‌ها:         فقط در فایل محلی platform/data/local-secrets.json (خارج از گیت)');
  console.log('  ➜  توقف سرور:         Ctrl + C');
  console.log('');
  if (process.argv.includes('--open')) {
    const url = `http://localhost:${PORT}`;
    try {
      if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { stdio: 'ignore', detached: true }).unref();
      else if (process.platform === 'darwin') spawn('open', [url], { stdio: 'ignore', detached: true }).unref();
      else spawn('xdg-open', [url], { stdio: 'ignore', detached: true }).unref();
    } catch {
      /* opening the browser is best-effort */
    }
  }
});

process.on('SIGINT', () => {
  console.log('\nخداحافظ! سرور متوقف شد.');
  server.close(() => process.exit(0));
});
process.on('SIGTERM', () => {
  server.close(() => process.exit(0));
});
}
