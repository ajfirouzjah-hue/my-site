// Platform configuration: paths, roles, permissions and security defaults.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// import.meta.url is unavailable inside bundled CommonJS-style worker modules; fall back safely.
let here = '/';
try {
  if (import.meta && import.meta.url) here = path.dirname(fileURLToPath(import.meta.url));
} catch {
  /* Cloudflare Worker bundle: paths are not used at runtime */
}

export const ROOT_DIR = path.resolve(here, '../..');

// v1.20: runtime-agnostic env lookup. In the Cloudflare Worker/DO build, runtime values
// (JWT secret, master key, cookie flags) are injected through globalThis.__NASAB_ENV__
// before the server modules are imported; on Node they come from process.env.
export const envGet = (key, fallback = undefined) => {
  const o = globalThis.__NASAB_ENV__;
  if (o && o[key] !== undefined && o[key] !== '') return o[key];
  return process.env[key] !== undefined ? process.env[key] : fallback;
};

export const DATA_DIR = envGet('NASAB_DATA_DIR') || path.resolve(here, '../data');

// v1.21: local-only secrets (demo account passwords, JWT secret, master key) live OUTSIDE git
// in platform/data/local-secrets.json (git-ignored). Nothing secret is stored in the repository.
export const LOCAL_SECRETS_FILE = envGet('NASAB_LOCAL_SECRETS_FILE') || path.join(DATA_DIR, 'local-secrets.json');
let _localSecrets = null;
export function localSecrets() {
  if (_localSecrets) return _localSecrets;
  let data = {};
  try {
    if (fs.existsSync(LOCAL_SECRETS_FILE)) data = JSON.parse(fs.readFileSync(LOCAL_SECRETS_FILE, 'utf8')) || {};
  } catch {
    data = {};
  }
  _localSecrets = data && typeof data === 'object' ? data : {};
  return _localSecrets;
}
export function saveLocalSecrets(patch) {
  const cur = localSecrets();
  Object.assign(cur, patch);
  try {
    fs.mkdirSync(path.dirname(LOCAL_SECRETS_FILE), { recursive: true });
    fs.writeFileSync(LOCAL_SECRETS_FILE, JSON.stringify(cur, null, 2), { encoding: 'utf8', mode: 0o600 });
  } catch {
    /* read-only filesystem / Cloudflare Workers: secrets come from env or DO storage */
  }
  return cur;
}
function resolveJwtSecret() {
  const env = envGet('NASAB_JWT_SECRET');
  if (env) return env;
  const s = localSecrets();
  if (typeof s.jwtSecret === 'string' && s.jwtSecret.length >= 32) return s.jwtSecret;
  const gen = crypto.randomBytes(32).toString('hex');
  saveLocalSecrets({ jwtSecret: gen });
  return gen;
}
export const DB_FILE = path.join(DATA_DIR, 'platform.db');
export const BACKUP_DIR = path.join(DATA_DIR, 'backups');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const DIST_DIR = path.join(ROOT_DIR, 'dist');

export const PORT = Number(envGet('PORT', 8787));
export const HOST = envGet('HOST', '127.0.0.1');
export const IS_PROD = envGet('NODE_ENV') === 'production';

// In production ALWAYS provide NASAB_JWT_SECRET via a secret manager; the local
// fallback keeps one-click testing frictionless.
export const JWT_SECRET = resolveJwtSecret();
export const ACCESS_TTL = 20 * 60; // 20 minutes
export const REFRESH_TTL_DAYS = 14;
export const REFRESH_COOKIE = 'nasab_rt';
export const MAX_LOGIN_ATTEMPTS = 8;
export const LOCK_MINUTES = 15;

export const PERMISSIONS = [
  ['dashboard:read', 'مشاهده داشبورد', 'عمومی'],
  ['clans:read', 'مشاهده طوایف', 'طوایف'],
  ['clans:write', 'مدیریت طوایف', 'طوایف'],
  ['members:read', 'مشاهده اعضا', 'اعضا'],
  ['members:write', 'افزودن/ویرایش اعضا', 'اعضا'],
  ['members:verify', 'تأیید اعضا', 'اعضا'],
  ['members:pii', 'مشاهده اطلاعات حساس (تلفن/کد ملی)', 'اعضا'],
  ['users:read', 'مشاهده کاربران', 'کاربران'],
  ['users:manage', 'مدیریت کاربران', 'کاربران'],
  ['roles:read', 'مشاهده نقش‌ها', 'کاربران'],
  ['roles:manage', 'مدیریت نقش‌ها و دسترسی‌ها', 'کاربران'],
  ['content:read', 'مشاهده محتوا', 'محتوا'],
  ['content:manage', 'مدیریت محتوا', 'محتوا'],
  ['notifications:read', 'مشاهده اطلاعیه‌ها', 'اطلاع‌رسانی'],
  ['notifications:send', 'ارسال اطلاعیه', 'اطلاع‌رسانی'],
  ['reports:read', 'مشاهده گزارش‌ها', 'گزارش'],
  ['audit:read', 'مشاهده لاگ ممیزی', 'امنیت'],
  ['backups:read', 'مشاهده پشتیبان‌ها', 'امنیت'],
  ['backups:manage', 'ایجاد/بررسی پشتیبان', 'امنیت'],
  ['settings:manage', 'مدیریت تنظیمات', 'امنیت'],
  ['tickets:read', 'مشاهده و پاسخ تیکت‌های پشتیبانی', 'پشتیبانی'],
  ['tickets:manage', 'مدیریت کامل تیکت‌ها و پیام‌های تماس', 'پشتیبانی'],
  ['privacy:read', 'مشاهده‌ی گزارش بازدیدها و حریم خصوصی', 'امنیت'],
];

/* ====================================================================== */
/*  v1.24 — Access-level standard (استاندارد سطوح کاربری)                  */
/*  Levels (higher = more authority):                                      */
/*    5  creator      سازنده (امین جباری فیروزجاه) — بالاترین سطح          */
/*    4  super_admin  مدیر کل                                              */
/*    3  security     تیم حراست (فقط گزارش‌های حریم خصوصی/بازدیدها)        */
/*    2  clan_admin / editor / verifier  کارکنان عملیاتی (محدود)           */
/*    1  member       عضو عادی                                             */
/*  Rules enforced across the API:                                         */
/*    • تغییرات اعضا (ثبت/ویرایش/تأیید/حذف/روابط/ورود گروهی) → فقط سطوح ۴ و ۵ */
/*    • صفحه و داده‌ی «درباره سازنده» → فقط سطوح ۴ و ۵                      */
/*    • لاگ ممیزی → فقط سطوح ۴ و ۵ (بالاترین سطح کاربری)                   */
/*    • گزارش بازدیدها و «چه کسی اطلاعات چه کسی را دید» → سطوح ۳، ۴ و ۵     */
/*    • تیکت‌های پشتیبانی → فقط تیکت‌های خود کاربر (ایجادکننده/گیرنده/مسئول) */
/*    • جزئیات اطلاعات اشخاص → فقط برای کاربران واردشده و با ثبت بازدید     */
/* ====================================================================== */

export const ROLE_LEVELS = {
  creator: 5,
  super_admin: 4,
  security: 3,
  clan_admin: 2,
  editor: 2,
  verifier: 2,
  member: 1,
};

const ALL_PERMISSIONS = PERMISSIONS.map(([key]) => key);

export const ROLES = [
  {
    key: 'creator',
    name: 'سازنده',
    description: 'بالاترین سطح کاربری؛ سازنده‌ی پلتفرم (امین جباری فیروزجاه) — دسترسی کامل به همه‌ی بخش‌ها',
    permissions: ALL_PERMISSIONS,
  },
  {
    key: 'super_admin',
    name: 'مدیر کل',
    description: 'مدیریت عالی پلتفرم: کاربران، محتوا، اعضا، لاگ ممیزی و تنظیمات',
    permissions: ALL_PERMISSIONS,
  },
  {
    key: 'security',
    name: 'تیم حراست',
    description: 'بررسی گزارش‌های حریم خصوصی: چه کاربری چه اطلاعاتی را دیده است و گزارش بازدیدها',
    permissions: ['privacy:read'],
  },
  {
    key: 'clan_admin',
    name: 'مدیر طایفه',
    description: 'مدیریت محتوا و اطلاع‌رسانی طایفه‌ی خود (محدود به طایفه)؛ بدون امکان تغییر اعضا یا مشاهده‌ی اطلاعات حساس',
    permissions: [
      'dashboard:read',
      'clans:read',
      'clans:write',
      'members:read',
      'users:read',
      'content:read',
      'content:manage',
      'notifications:read',
      'notifications:send',
      'reports:read',
    ],
  },
  {
    key: 'editor',
    name: 'ویرایشگر',
    description: 'ثبت و ویرایش محتوای طایفه (بدون تغییر اعضا و بدون اطلاعات حساس)',
    permissions: ['dashboard:read', 'clans:read', 'members:read', 'content:read', 'content:manage', 'notifications:read', 'reports:read'],
  },
  {
    key: 'verifier',
    name: 'تأییدکننده',
    description: 'مشاهده‌ی اعضای طایفه (تغییر/تأیید اعضا فقط با مدیر کل و سازنده است)',
    permissions: ['dashboard:read', 'clans:read', 'members:read', 'notifications:read', 'reports:read'],
  },
  {
    key: 'member',
    name: 'عضو',
    description: 'دسترسی پایه: مشاهده‌ی اطلاعات عمومی، جزئیات افراد (پس از ورود و با ثبت بازدید) و تیکت‌های خود',
    permissions: ['clans:read', 'members:read', 'content:read', 'notifications:read'],
  },
];

// Initial bootstrap accounts. Passwords are NEVER stored in the repository: on first run random
// passwords are generated into the local (git-ignored) platform/data/local-secrets.json file.
export const SEED_USERS = [
  { email: 'admin@nasab.local', name: 'امین جباری فیروزجاه (سازنده)', role: 'creator', clanId: null, phone: '09110000000' },
  { email: 'clanadmin@nasab.local', name: 'مدیر طایفه‌ی نمونه', role: 'clan_admin', clanId: 1, phone: '09110000001' },
  { email: 'editor@nasab.local', name: 'ویرایشگر محتوا', role: 'editor', clanId: 1, phone: '09110000002' },
  { email: 'verifier@nasab.local', name: 'تأییدکننده‌ی اعضا', role: 'verifier', clanId: 1, phone: '09110000003' },
  { email: 'member@nasab.local', name: 'عضو نمونه', role: 'member', clanId: null, phone: '09110000004' },
];

// ── v1.22: login methods ────────────────────────────────────────────────
// 1) Email + password (default)
// 2) Phone number + one-time code (OTP)
// 3) Google OAuth 2.0 (enabled when GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET are provided)
export const OTP_TTL_SECONDS = Number(envGet('NASAB_OTP_TTL', 300));
export const OTP_MAX_ATTEMPTS = 5;
// Production default: OTP codes are NEVER returned in API responses. For automated tests only,
// set NASAB_OTP_DEBUG=1 (or enable «حالت آزمایشی کد» in the admin SMS settings panel).
export const SMS_WEBHOOK_URL = envGet('NASAB_SMS_WEBHOOK_URL') || '';
export const GOOGLE_CLIENT_ID = envGet('GOOGLE_CLIENT_ID') || '';
export const GOOGLE_CLIENT_SECRET = envGet('GOOGLE_CLIENT_SECRET') || '';
export const GOOGLE_REDIRECT_URI = envGet('GOOGLE_REDIRECT_URI') || '';
export const GOOGLE_AUTH_URL = envGet('GOOGLE_AUTH_URL') || 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_TOKEN_URL = envGet('GOOGLE_TOKEN_URL') || 'https://oauth2.googleapis.com/token';
export const GOOGLE_USERINFO_URL = envGet('GOOGLE_USERINFO_URL') || 'https://openidconnect.googleapis.com/v1/userinfo';
export const GOOGLE_ENABLED = Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET);
