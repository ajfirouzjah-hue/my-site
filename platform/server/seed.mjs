// Deterministic seed: 120 clans across Bandpey-e Sharqi & Gharbi (Babol), ~1200 members,
// demo users for every role, CMS pages, announcements and initial settings.
// NOTE: clan/village/member data here is DEMO seed data for local testing; real clan
// information must be verified and imported by local administrators.
import crypto from 'node:crypto';
import { db, initSchema, run, get, all, tx } from './db.mjs';
import { hashPassword, encryptField, blindIndex } from './crypto.mjs';
import { ROLES, PERMISSIONS, SEED_USERS } from './config.mjs';
import { seedPasswordFor } from './local-secrets.mjs';
import { MAZANDARAN_VILLAGES } from './mazandaran-villages.mjs';

const memberCode = (clanId, memberId) => `BP-${clanId}-${memberId}-${crypto.createHash('sha256').update(`nasab:${memberId}`).digest('hex').slice(0, 4).toUpperCase()}`;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VILLAGES_EAST = ['لاله‌بند', 'سلیمان‌کلا', 'ازارسی', 'لدار', 'بیزکی', 'کوهی‌خیل', 'بندبنی', 'پایین‌بندبنی', 'بالابندبنی', 'تیرکلا', 'میربازار', 'شهیدآباد', 'گنج‌کلا', 'نوکلا', 'گلنار', 'کرسی‌کلا', 'شیرسوار', 'اوجاکله', 'کلاگرمحله', 'درزی‌کلا'];
const VILLAGES_WEST = ['انجیلس', 'گاوزن', 'سفیدتراب', 'اریکلا', 'بیشه‌سر', 'زرین‌کلا', 'کلامحله', 'شوب‌کلا', 'سنگ‌چین', 'کاردی‌کلا', 'لت‌کلا', 'ملاکلا', 'هندوکلا', 'تالاندشت', 'نارنج‌بن', 'اوارد', 'کلاگرکلا', 'شیخ‌کلا', 'پایین‌کلا', 'بالاکلا'];

const SURNAMES = [
  'بندپی', 'بابایی', 'محمدی', 'رضایی', 'حسینی', 'موسوی', 'علی‌پور', 'قلی‌پور', 'رمضانی', 'قاسمی', 'احمدی', 'جعفری', 'کریمی', 'مرادی', 'یوسفی', 'صادقی', 'عباسی', 'رحیمی', 'اکبری', 'نوری',
  'شریفی', 'طالبی', 'غلامی', 'فتحی', 'هاشمی', 'مهدوی', 'نعمتی', 'ولی‌زاده', 'یزدانی', 'تقوی', 'ثابت', 'جلالی', 'حبیبی', 'خلیلی', 'داوودی', 'رستمی', 'زمانی', 'سعیدی', 'شاکری', 'صالحی',
  'ضیایی', 'عابدی', 'فرهادی', 'قربانی', 'کاظمی', 'گرامی', 'لطفی', 'محمودی', 'نجفی', 'همتی', 'امیری', 'بهرامی', 'پورمحمد', 'ترابی', 'جمالی', 'چراغی', 'حکیمی', 'خسروی', 'درویشی', 'ذاکری',
  'رجبی', 'زارعی', 'سالاری', 'سروری', 'سلیمانی', 'شعبانی', 'شکوهی', 'صابری', 'صفری', 'طهماسبی', 'عادلی', 'عرب', 'غفاری', 'فلاحی', 'قنبری', 'کاوه', 'کیانی', 'گلستانی', 'لشکری', 'مجیدی',
  'محسنی', 'مشکینی', 'ملکی', 'منصوری', 'مهدی‌پور', 'موسویان', 'میرشکار', 'نادری', 'نظری', 'نیک‌پور', 'وفایی', 'هدایتی', 'یعقوبی', 'یگانه', 'اسدی', 'اشرفی', 'اصغری', 'افشار', 'الیاسی', 'امامی',
  'بارانی', 'بختیاری', 'برزگر', 'بیگ‌زاده', 'پاکدل', 'پیرزاد', 'توکلی', 'جباری', 'حسن‌پور', 'خدادادی', 'دهقان', 'رجایی', 'زحمت‌کش', 'سبحانی', 'شفیعی', 'صمدی', 'طاهری', 'عزیزی', 'علی‌زاده', 'غنی‌زاده',
  'فاضلی', 'قادری', 'کرمی', 'کیانی‌فر', 'گودرزی', 'میرزایی', 'نصیری', 'وحیدی', 'هوشمند', 'یاسمی', 'اسلامی', 'باقری', 'پناهی', 'جهانگیری', 'حیدری', 'خانی', 'رضوانی', 'سعادتی', 'شمس', 'صالحیان',
];

const MALE_NAMES = ['علی', 'محمد', 'حسن', 'حسین', 'رضا', 'مهدی', 'احمد', 'محمود', 'ابراهیم', 'اسماعیل', 'جواد', 'کاظم', 'رحیم', 'کریم', 'صادق', 'ناصر', 'یوسف', 'موسی', 'قاسم', 'رمضان', 'ولی', 'قدرت', 'شعبان', 'حیدر', 'مرتضی', 'مجید', 'سعید', 'مسعود', 'فرهاد', 'بیژن', 'پرویز', 'منصور', 'داوود', 'سهراب', 'بهرام', 'آرش', 'سینا', 'امیر', 'پویا', 'کیان', 'رهام', 'بردیا', 'سامان', 'نیما', 'آرمین', 'مهرداد'];
const FEMALE_NAMES = ['فاطمه', 'زهرا', 'مریم', 'خدیجه', 'رقیه', 'سکینه', 'معصومه', 'راضیه', 'طاهره', 'صدیقه', 'کبری', 'نرگس', 'سمیه', 'لیلا', 'شهناز', 'پروین', 'اشرف', 'ایران', 'گلناز', 'ماهرخ', 'فروغ', 'شکوفه', 'ناهید', 'مینا', 'مهتاب', 'رها', 'نیلوفر', 'یاسمن', 'غزل', 'باران', 'هستی', 'مهسا', 'الناز', 'شیرین', 'سحر', 'ترانه', 'روشنا', 'آوا', 'هلیا', 'کیانا', 'درسا', 'الناز', 'سوگند', 'بهاره', 'نگار'];
const OCCUPATIONS_M = ['کشاورز', 'باغدار', 'دامدار', 'کارگر ساختمانی', 'راننده', 'معلم', 'کارمند بازنشسته', 'آهنگر', 'نجار', 'بازاری', 'پیمانکار', 'مهندس', 'پزشک', 'روحانی', 'خیاط'];
const OCCUPATIONS_F = ['خانه‌دار', 'خیاط', 'معلم', 'پرستار', 'فروشنده', 'بافنده', 'آشپز', 'کارمند', 'پزشک', 'دانشجو', 'بازنشسته', 'کشاورز', 'هنرمند'];
const STUDENT_OCC = ['دانش‌آموز', 'دانشجو'];
const BIO_M = ['اهل محل و کشاورزی؛ خاطراتش را برای نوه‌ها تعریف می‌کرد.', 'سال‌ها در کار بنایی و کشاورزی زحمت کشید.', 'از بزرگان مورد احترام طایفه بود.', 'عاشق شعر و صدای جنگل‌های بندپی.', 'با دست‌های خود خانه‌ی خانوادگی را ساخت.', 'در تعزیه و مراسم محلی نقش داشت.'];
const BIO_F = ['به خیاطی و آشپزی محلی شهرت داشت.', 'قرآن و شعر را برای بچه‌ها می‌خواند.', 'نگهدارنده‌ی خاطرات و عکس‌های خانوادگی بود.', 'در کارهای کشاورزی و باغ همراه خانواده بود.', 'مهمان‌نوازی‌اش زبانزد فامیل بود.', 'با صبر و مهربانی خانه را گرم نگه می‌داشت.'];

const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];
const pad2 = (n) => String(n).padStart(2, '0');
const isoDate = (year, rng) => `${year}-${pad2(1 + Math.floor(rng() * 12))}-${pad2(1 + Math.floor(rng() * 28))}`;

function generateTree(clanId, surname, village, region, large, rng) {
  const regionName = region === 'east' ? 'بندپی شرقی' : 'بندپی غربی';
  const usedFirst = new Set();
  const members = [];
  const rels = [];
  const add = (gender, gen, birthYear, opts = {}) => {
    const pool = gender === 'male' ? MALE_NAMES : FEMALE_NAMES;
    let first = pick(rng, pool);
    let guard = 0;
    while (usedFirst.has(first) && guard < 60) {
      first = pick(rng, pool);
      guard += 1;
    }
    usedFirst.add(first);
    const deathYear = opts.death !== undefined ? opts.death : birthYear < 1948 ? birthYear + 58 + Math.floor(rng() * 22) : null;
    const age = 2026 - birthYear;
    const occupation =
      gen === 3
        ? pick(rng, STUDENT_OCC)
        : gen === 2 && age < 30
          ? pick(rng, STUDENT_OCC)
          : gender === 'male'
            ? pick(rng, OCCUPATIONS_M)
            : pick(rng, OCCUPATIONS_F);
    const last = opts.last || surname;
    const moved = gen >= 2 && rng() < 0.28;
    const residence = moved ? `${pick(rng, ['بابل', 'آمل', 'قائم‌شهر', 'تهران'])}، ${pick(rng, ['مرکز شهر', 'محله‌ی قدیمی', 'شهرک'])}` : `${village}، ${regionName}`;
    const bio = gen === 3 ? pick(rng, ['در حال تحصیل و علاقه‌مند به ورزش و رایانه.', 'به هنر و موسیقی علاقه دارد.', 'دانش‌آموز کوشا و اهل کتاب.']) : gender === 'male' ? pick(rng, BIO_M) : pick(rng, BIO_F);
    const phone = rng() < 0.5 ? `0911${String(1000000 + Math.floor(rng() * 8999999)).slice(0, 7)}` : null;
    const nid = rng() < 0.35 ? `008${String(1000000 + Math.floor(rng() * 8999999)).slice(0, 7)}` : null;
    const pending = gen >= 2 && rng() < 0.16;
    const privacy = gen === 2 && rng() < 0.08 ? 'members' : gen === 3 && rng() < 0.05 ? 'private' : 'public';
    members.push({
      first_name: first,
      last_name: last,
      gender,
      birth_date: isoDate(birthYear, rng),
      death_date: deathYear ? isoDate(deathYear, rng) : null,
      generation: gen,
      residence,
      occupation,
      bio,
      phone,
      nid,
      privacy,
      status: pending ? 'pending' : 'verified',
    });
    return members.length - 1; // index inside members array
  };
  const rel = (from, to, type) => rels.push({ from, to, type });

  const h = add('male', 0, 1916 + Math.floor(rng() * 12));
  const w = add('female', 0, 1920 + Math.floor(rng() * 10));
  rel(h, w, 'spouse');

  const gen1Count = large ? 3 : 2;
  const couples = [];
  for (let i = 0; i < gen1Count; i++) {
    const child = add(i % 2 === 0 ? 'male' : 'female', 1, 1942 + i * 6 + Math.floor(rng() * 6));
    rel(h, child, 'parent');
    rel(w, child, 'parent');
    const spouse = add(members[child].gender === 'male' ? 'female' : 'male', 1, 1944 + i * 6 + Math.floor(rng() * 6), {
      last: SURNAMES[(clanId * 7 + i * 13) % SURNAMES.length],
    });
    rel(child, spouse, 'spouse');
    couples.push([child, spouse]);
  }

  const gen2 = [];
  couples.forEach(([a, b], idx) => {
    const count = idx === 0 ? 2 : large ? 2 : 1;
    for (let k = 0; k < count; k++) {
      const child = add(k % 2 === 0 ? 'male' : 'female', 2, 1968 + idx * 5 + k * 3 + Math.floor(rng() * 4));
      rel(a, child, 'parent');
      rel(b, child, 'parent');
      gen2.push(child);
    }
  });

  const gen3Parents = gen2.slice(0, large ? 3 : 2);
  gen3Parents.forEach((parent, idx) => {
    const count = large ? (idx === 0 ? 2 : 1) : idx === 0 ? 1 : 0;
    for (let k = 0; k < count; k++) {
      const child = add(k % 2 === 0 ? 'female' : 'male', 3, 1992 + idx * 5 + k * 3 + Math.floor(rng() * 4));
      rel(parent, child, 'parent');
    }
  });

  return { members, rels };
}

function seedRbac() {
  for (const [key, name, group] of PERMISSIONS) {
    run('INSERT OR IGNORE INTO permissions (key, name, group_name) VALUES (?, ?, ?)', key, name, group);
  }
  const permId = Object.fromEntries(db.prepare('SELECT id, key FROM permissions').all().map((r) => [r.key, r.id]));
  for (const role of ROLES) {
    run('INSERT OR IGNORE INTO roles (key, name, description) VALUES (?, ?, ?)', role.key, role.name, role.description);
    const roleRow = get('SELECT id FROM roles WHERE key = ?', role.key);
    for (const p of role.permissions) {
      run('INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)', roleRow.id, permId[p]);
    }
  }
}

function seedUsers() {
  // v1.24: bootstrap staff (clan_admin/editor/verifier) must belong to a clan that really exists.
  // On a database without the demo seed (e.g. production data where clan 1 is absent) fall back to the first real clan.
  const fallbackClan = (() => {
    const c = get('SELECT id FROM clans ORDER BY id LIMIT 1');
    return c ? c.id : null;
  })();
  for (const u of SEED_USERS) {
    const existing = get('SELECT id FROM users WHERE email = ?', u.email);
    // Prefer the configured clan; on a database where that clan does not exist (production data without the
    // demo seed) bind staff to the first real clan. On a brand-new DB the demo clans are inserted right after
    // seedUsers(), so keep the configured id when no clan exists yet.
    const clanId = u.clanId
      ? (get('SELECT id FROM clans WHERE id = ?', u.clanId) ? u.clanId : (fallbackClan ?? u.clanId))
      : null;
    if (existing) {
      // keep an existing bootstrap staff account bound to an existing clan (repairs DBs where clan 1 is missing)
      if (clanId) run('UPDATE user_roles SET clan_id = ? WHERE user_id = ? AND clan_id IS NOT NULL AND clan_id NOT IN (SELECT id FROM clans)', clanId, existing.id);
      continue;
    }
    const phone = u.phone || '09110000000';
    const r = run(
      'INSERT INTO users (email, name, password_hash, phone_enc, phone_hash) VALUES (?, ?, ?, ?, ?)',
      u.email,
      u.name,
      hashPassword(seedPasswordFor(u.email)),
      encryptField(phone),
      blindIndex(phone),
    );
    const role = get('SELECT id FROM roles WHERE key = ?', u.role);
    run('INSERT OR IGNORE INTO user_roles (user_id, role_id, clan_id) VALUES (?, ?, ?)', r.lastInsertRowid, role.id, clanId);
  }
}

function seedActiveUsers() {
  // demo last-login timestamps (only when missing) so the active-users page has meaningful data
  const logins = { 'admin@nasab.local': '-20 minutes', 'clanadmin@nasab.local': '-2 hours', 'editor@nasab.local': '-1 days', 'verifier@nasab.local': '-2 days', 'member@nasab.local': '-4 days' };
  for (const [email, when] of Object.entries(logins)) {
    run("UPDATE users SET last_login_at = datetime('now', ?) WHERE email = ? AND last_login_at IS NULL", when, email);
  }
  // demo audit activity (only when the audit log is empty)
  if (get('SELECT COUNT(*) AS c FROM audit_logs').c === 0) {
    const plan = [
      ['admin@nasab.local', ['auth.login', 'member.verify', 'clan.update', 'ticket.reply', 'backup.create', 'member.update', 'user.update', 'auth.login', 'page.update', 'clan.update', 'member.verify', 'ticket.update', 'role.permissions_update', 'auth.login', 'clan.update', 'member.update', 'notification.send', 'backup.verify', 'member.verify', 'auth.login', 'clan.update', 'ticket.reply', 'member.update', 'auth.login']],
      ['clanadmin@nasab.local', ['auth.login', 'member.create', 'member.update', 'member.update', 'member.verify', 'ticket.create', 'member.create', 'member.update', 'auth.login', 'member.update', 'member.verify', 'ticket.reply', 'member.update', 'auth.login']],
      ['editor@nasab.local', ['auth.login', 'member.create', 'member.update', 'page.update', 'member.update', 'auth.login', 'page.create', 'member.update', 'auth.login']],
      ['verifier@nasab.local', ['auth.login', 'member.verify', 'member.verify', 'member.verify', 'ticket.reply', 'auth.login']],
      ['member@nasab.local', ['auth.login', 'ticket.create', 'ticket.reply', 'auth.login']],
    ];
    for (const [email, actions] of plan) {
      const usr = get('SELECT id, email FROM users WHERE email = ?', email);
      if (!usr) continue;
      actions.forEach((action, i) => {
        run("INSERT INTO audit_logs (user_id, actor, action, entity, entity_id, detail, ip, created_at) VALUES (?, ?, ?, '', '', '', '127.0.0.1', datetime('now', ?))", usr.id, usr.email, action, `-${(actions.length - i) * 7} hours`);
      });
    }
  }
  // demo clan managers so «طایفه‌های دارای مدیر» is meaningful on a fresh install
  if (get('SELECT COUNT(*) AS c FROM clan_managers').c === 0) {
    const pairs = [['clanadmin@nasab.local', 1], ['editor@nasab.local', 1], ['clanadmin@nasab.local', 121], ['verifier@nasab.local', 122], ['editor@nasab.local', 123]];
    for (const [email, clanId] of pairs) {
      const usr = get('SELECT id FROM users WHERE email = ?', email);
      if (usr && get('SELECT id FROM clans WHERE id = ?', clanId)) run('INSERT OR IGNORE INTO clan_managers (clan_id, user_id) VALUES (?, ?)', clanId, usr.id);
    }
  }
}

function seedTickets() {
  if (get('SELECT COUNT(*) AS c FROM tickets').c > 0) return;
  const u = (email) => get('SELECT id, name, email FROM users WHERE email = ?', email);
  const admin = u('admin@nasab.local'); const member = u('member@nasab.local'); const clanadmin = u('clanadmin@nasab.local');
  const editor = u('editor@nasab.local'); const verifier = u('verifier@nasab.local');
  if (!admin || !member || !clanadmin || !editor || !verifier) return;
  const add = (t, msgs) => {
    const r = run(
      "INSERT INTO tickets (subject, category, department, recipient_type, recipient_user_id, priority, status, created_by, created_name, created_email, assigned_to, created_at, updated_at, last_reply_at, closed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', ?), datetime('now', ?), ?, ?)",
      t.subject, t.category, t.department || 'support', t.recipient_type || 'department', t.recipient_user_id ?? null, t.priority, t.status, t.created_by.id, t.created_by.name, t.created_by.email, t.assigned_to ?? null, t.when, t.when, t.when, t.status === 'closed' ? t.when : null,
    );
    const id = r.lastInsertRowid;
    run('UPDATE tickets SET code = ? WHERE id = ?', `TK-${String(id).padStart(6, '0')}`, id);
    for (const m of msgs) run("INSERT INTO ticket_messages (ticket_id, author_user_id, author_name, author_role, body, created_at) VALUES (?, ?, ?, ?, ?, datetime('now', ?))", id, m.user ? m.user.id : null, m.name, m.role, m.body, m.when || t.when);
  };
  add({ subject: 'مشکل در نمایش کارت اعضای طایفه', category: 'technical', department: 'support', recipient_type: 'department', priority: 'high', status: 'in_review', created_by: member, assigned_to: admin.id, when: '-2 days' }, [
    { user: member, name: member.name, role: 'creator', body: 'سلام؛ وقتی روی کارت یکی از اعضای طایفه کلیک می‌کنم، اطلاعات چند لحظه دیر نمایش داده می‌شود. لطفاً بررسی کنید.', when: '-2 days' },
    { name: 'سامانه', role: 'system', body: 'تیکت ثبت شد و به «پشتیبانی فنی» ارجاع داده شد.', when: '-2 days' },
    { user: admin, name: admin.name, role: 'staff', body: 'سلام، مشکل را بررسی کردیم و در حال بهینه‌سازی بارگذاری کارت‌ها هستیم. نتیجه به‌زودی اطلاع داده می‌شود.', when: '-1 days' },
    { name: 'سامانه', role: 'system', body: 'وضعیت تیکت به «در حال بررسی» تغییر یافت.', when: '-1 days' },
  ]);
  add({ subject: 'درخواست راهنمایی برای اصلاح اطلاعات نیای طایفه', category: 'genealogy', department: 'clans', recipient_type: 'supervisor', priority: 'normal', status: 'open', created_by: clanadmin, when: '-1 days' }, [
    { user: clanadmin, name: clanadmin.name, role: 'creator', body: 'با سلام؛ قصد دارم نام و سال تولد نیای بزرگ طایفه را اصلاح کنم. لطفاً راهنمایی بفرمایید چه مدارکی لازم است.', when: '-1 days' },
    { name: 'سامانه', role: 'system', body: 'تیکت ثبت شد و به «همه‌ی سرپرستان (مدیران کل)» ارجاع داده شد.', when: '-1 days' },
  ]);
  add({ subject: 'پیشنهاد افزودن راهنمای تصویری ثبت عکس', category: 'suggestion', department: 'content', recipient_type: 'member', recipient_user_id: verifier.id, priority: 'low', status: 'closed', created_by: editor, when: '-4 days' }, [
    { user: editor, name: editor.name, role: 'creator', body: 'پیشنهاد می‌کنم برای ثبت عکس اعضا یک راهنمای تصویری کوتاه در صفحه راهنما اضافه شود.', when: '-4 days' },
    { name: 'سامانه', role: 'system', body: `تیکت ثبت شد و به «عضو: ${verifier.name}» ارجاع داده شد.`, when: '-4 days' },
    { user: verifier, name: verifier.name, role: 'staff', body: 'پیشنهاد خوبی است؛ به بخش محتوا منتقل شد و در به‌روزرسانی بعدی راهنما لحاظ می‌شود.', when: '-3 days' },
    { user: editor, name: editor.name, role: 'creator', body: 'ممنون از پیگیری شما.', when: '-3 days' },
    { user: admin, name: admin.name, role: 'staff', body: 'تیکت بسته شد.', when: '-3 days' },
  ]);
  add({ subject: 'درخواست ویرایش مشخصات پدر بزرگ در شجره‌نامه', category: 'genealogy', department: 'clans', recipient_type: 'supervisor', priority: 'normal', status: 'open', created_by: editor, when: '-2 days' }, [
    { user: editor, name: editor.name, role: 'creator', body: 'سلام؛ نام پدر بزرگ در شجره‌نامه اشتباه ثبت شده است. لطفاً برای اصلاح راهنمایی کنید.', when: '-2 days' },
    { name: 'سامانه', role: 'system', body: 'تیکت ثبت شد و به «همه‌ی سرپرستان (مدیران کل)» ارجاع داده شد.', when: '-2 days' },
  ]);
}


/* ------------------------------ v1.3 additions ------------------------------ */

function seedV13() {
  // ethnicities
  const eths = [
    ['mazani', 'مازنی', '#e8b56a', 'مردمان بومی مازندران و منطقه‌ی بندپی'],
    ['gilak', 'گیلک', '#5eead4', 'مردمان گیلان و نواحی همسایه'],
    ['tork', 'ترک', '#fb8fb4', 'اقوام ترک‌زبان'],
    ['kord', 'کرد', '#b39bfa', 'اقوام کرد'],
    ['lor', 'لر', '#7cc4ff', 'اقوام لر'],
    ['arab', 'عرب', '#f6c177', 'اقوام عرب‌زبان'],
  ];
  for (const [key, name, color, desc] of eths) run('INSERT OR IGNORE INTO ethnicities (key, name, color, description) VALUES (?, ?, ?, ?)', key, name, color, desc);
  const mazani = get("SELECT id FROM ethnicities WHERE key = 'mazani'").id;
  run('UPDATE clans SET ethnicity_id = ? WHERE ethnicity_id IS NULL', mazani);

  // places: villages + Mazandaran counties + Iran cities + countries
  const places = [];
  for (const v of all('SELECT name, region FROM villages')) places.push([v.name, 'village', v.region === 'east' ? 'بندپی شرقی' : 'بندپی غربی', 'ایران']);
  const counties = ['آمل', 'بابل', 'بابلسر', 'بهشهر', 'تنکابن', 'جویبار', 'چالوس', 'رامسر', 'ساری', 'سوادکوه', 'سوادکوه شمالی', 'سیمرغ', 'عباس‌آباد', 'فریدونکنار', 'قائم‌شهر', 'کلاردشت', 'گلوگاه', 'محمودآباد', 'میاندورود', 'نکا', 'نور', 'نوشهر'];
  for (const c of counties) places.push([c, 'county', 'مازندران', 'ایران']);
  const cities = ['تهران', 'کرج', 'اصفهان', 'مشهد', 'شیراز', 'تبریز', 'قم', 'اهواز', 'کرمانشاه', 'ارومیه', 'رشت', 'زاهدان', 'همدان', 'کرمان', 'یزد', 'اردبیل', 'بندرعباس', 'اراک', 'اسلامشهر', 'زنجان', 'سنندج', 'قزوین', 'خرم‌آباد', 'گرگان', 'سمنان', 'بجنورد', 'بوشهر', 'بیرجند', 'ایلام', 'شهرکرد', 'یاسوج', 'ساری', 'نوشهر', 'چالوس', 'آمل', 'بابل', 'قائم‌شهر', 'بهشهر'];
  for (const c of cities) places.push([c, 'city', '', 'ایران']);
  const countries = ['ایران', 'آلمان', 'آمریکا', 'کانادا', 'انگلستان', 'فرانسه', 'سوئد', 'استرالیا', 'ترکیه', 'امارات متحده عربی', 'قطر', 'کویت', 'عمان', 'عراق', 'ژاپن', 'مالزی', 'هلند', 'نروژ', 'دانمارک', 'اتریش', 'سوئیس', 'ایتالیا', 'اسپانیا', 'روسيه', 'گرجستان', 'ارمنستان', 'آذربایجان', 'ترکمنستان', 'افغانستان', 'پاکستان'];
  for (const c of countries) places.push([c, 'country', '', c]);
  for (const p of places) run('INSERT OR IGNORE INTO places (name, type, province, country) VALUES (?, ?, ?, ?)', p[0], p[1], p[2], p[3]);

  // Afraban village (shown first in villages UI)
  run("INSERT OR IGNORE INTO villages (name, region, population, households, description) VALUES ('افرابن', 'west', 3180, 760, 'روستای افرابن در بندپی غربی بابل؛ خاستگاه طایفه‌ی ادبون (ادبی) و زیرطایفه‌های آن. آمار نمونه است.')");
  const afraban = get("SELECT id FROM villages WHERE name = 'افرابن'");

  // Adabon (Adabi) clan + sub-tribes Jabbari & Rezaei
  const ensureClan = (slug, name, surname, village, region, description, parentId, extra = {}) => {
    let row = get("SELECT * FROM clans WHERE slug = ? OR (? = 'adabon' AND slug = 'adabi') OR (? = 'adabon-jabbari' AND slug = 'adabi-jabbari') OR (? = 'adabon-rezaei' AND slug = 'adabi-rezaei')", slug, slug, slug, slug);
    if (row) return row.id;
    const r = run(
      'INSERT INTO clans (slug, name, surname, village, region, description, color, verified, village_id, parent_clan_id, ethnicity_id, origin_tags, martyrs, honors, surname_changes, residence_tags) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)',
      slug, name, surname, village, region, description, extra.color || '#f4c97a', afraban.id, parentId, mazani,
      JSON.stringify(extra.origin_tags || []), JSON.stringify(extra.martyrs || []), JSON.stringify(extra.honors || []), JSON.stringify(extra.surname_changes || []), JSON.stringify(extra.residences || []),
    );
    return Number(r.lastInsertRowid);
  };

  const adabonDesc = `طایفه‌ی ادبون که در منطقه به «ادبی» نیز شناخته می‌شود، یکی از طوایف قدیمی بندپی بابل است. بر پایه‌ی اطلاعات شفاهی و نام‌های خانوادگی رایج، خاستگاه اصلی آن روستای افرابن در بندپی غربی دانسته می‌شود و شاخه‌هایی از آن در روستاهای همجوار و شهرهای مازندران پراکنده‌اند. زیرطایفه‌های شناخته‌شده‌ی آن شامل جباری و رضایی است؛ برخی خانواده‌ها در طول زمان نام خانوادگی خود را از ادبون/ادبی به نام‌های دیگر تغییر داده‌اند.

توجه: این متن یک پژوهش مقدماتی و نیازمند راستی‌آزمایی میدانی با بزرگان طایفه و اسناد محلی است. در جستجوی اینترنتی انجام‌شده منبع معتبر و مستقلی درباره‌ی این طایفه یافت نشد؛ بنابراین از ثبت ادعای تأییدنشده خودداری شده است.`;
  const adabonMartyrs = [
    { name: 'شهدای طایفه ادبون (فهرست در حال تکمیل)', year: '', note: 'برای ثبت اطلاعات دقیق شهدا، نام، نام پدر، سال و محل شهادت را از مدیر طایفه یا بنیاد شهید دریافت کنید.' },
  ];
  const adabonHonors = [
    { title: 'مقام‌آوران و افتخارات طایفه', person: '', year: '', note: 'این بخش توسط مدیر طایفه تکمیل می‌شود؛ نمونه‌ی نمایشی.' },
  ];
  const adabonId = ensureClan('adabon', 'طایفه‌ی ادبون (ادبی)', 'ادبون', 'افرابن', 'west', adabonDesc, null, {
    color: '#f4c97a',
    origin_tags: ['ادبون', 'ادبی', 'افرابن', 'بندپی غربی', 'مازندران'],
    martyrs: adabonMartyrs,
    honors: adabonHonors,
    surname_changes: ['ادبی', 'ادبون‌زاده', 'جباری (زیرطایفه)', 'رضایی (زیرطایفه)'],
    residences: [{ label: 'افرابن، بندپی غربی، بابل', country: 'ایران', type: 'روستا' }, { label: 'بابل، مازندران', country: 'ایران', type: 'شهر' }],
  });
  const jabbariId = ensureClan('adabon-jabbari', 'طایفه‌ی جباری (زیرطایفه‌ی ادبون)', 'جباری', 'افرابن', 'west', 'زیرطایفه‌ی جباری از طایفه‌ی ادبون (ادبی)؛ اطلاعات مقدماتی و نیازمند تأیید میدانی.', adabonId, { color: '#f8dba6', origin_tags: ['جباری', 'ادبون', 'افرابن'] });
  const rezaeiId = ensureClan('adabon-rezaei', 'طایفه‌ی رضایی (زیرطایفه‌ی ادبون)', 'رضایی', 'افرابن', 'west', 'زیرطایفه‌ی رضایی از طایفه‌ی ادبون (ادبی)؛ اطلاعات مقدماتی و نیازمند تأیید میدانی.', adabonId, { color: '#fb8fb4', origin_tags: ['رضایی', 'ادبون', 'افرابن'] });
  void jabbariId; void rezaeiId;

  // members for Adabon and its sub-tribes (if empty)
  for (const [cid, surname, large] of [[adabonId, 'ادبون', true], [jabbariId, 'جباری', false], [rezaeiId, 'رضایی', false]]) {
    const c = get('SELECT * FROM clans WHERE id = ?', cid);
    if (!c || get('SELECT COUNT(*) AS n FROM members WHERE clan_id = ?', cid).n > 0) continue;
    const rng = mulberry32(5000 + cid * 17);
    const tree = generateTree(cid, surname, c.village, c.region, large, rng);
    const ids = [];
    for (const m of tree.members) {
      const res = run(
        'INSERT INTO members (clan_id, first_name, last_name, gender, birth_date, death_date, generation, residence, occupation, bio, phone_enc, phone_hash, national_id_enc, privacy, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        cid, m.first_name, m.last_name, m.gender, m.birth_date, m.death_date, m.generation, m.residence, m.occupation, m.bio,
        m.phone ? encryptField(m.phone) : null, m.phone ? blindIndex(m.phone) : null, m.nid ? encryptField(m.nid) : null, m.privacy, m.status,
      );
      const mid = Number(res.lastInsertRowid);
      run('UPDATE members SET code = ? WHERE id = ?', memberCode(cid, mid), mid);
      ids.push(mid);
    }
    for (const rel of tree.rels) run('INSERT OR IGNORE INTO relations (clan_id, from_member, to_member, type) VALUES (?, ?, ?, ?)', cid, ids[rel.from], ids[rel.to], rel.type);
    const elders = ids.slice(0, 3);
    run('UPDATE clans SET elders = ? WHERE id = ?', JSON.stringify(elders), cid);
  }
  // v1.4: official naming is 'فامیلی ادبی' / 'طایفه ادبی' (not 'ادبون')
  run("UPDATE clans SET name = REPLACE(name, 'طایفه‌ی ادبون (ادبی)', 'طایفه‌ی ادبی') WHERE name LIKE '%ادبون%'");
  run("UPDATE clans SET surname = 'ادبی', slug = 'adabi' WHERE slug = 'adabon'");
  run("UPDATE clans SET name = REPLACE(name, 'طایفه‌ی جباری (زیرطایفه‌ی ادبون)', 'فامیلی جباری (زیرمجموعه‌ی طایفه‌ی ادبی)') WHERE name LIKE '%جباری%'");
  run("UPDATE clans SET name = REPLACE(name, 'طایفه‌ی رضایی (زیرطایفه‌ی ادبون)', 'فامیلی رضایی (زیرمجموعه‌ی طایفه‌ی ادبی)') WHERE name LIKE '%رضایی%'");
  run("UPDATE clans SET description = REPLACE(REPLACE(description, 'ادبون', 'ادبی'), 'طایفه‌ی ادبی که در منطقه به «ادبی» نیز شناخته می‌شود', 'طایفه‌ی ادبی (فامیلی ادبی)') WHERE description LIKE '%ادبون%'");
  run("UPDATE clans SET origin_tags = REPLACE(origin_tags, 'ادبون', 'ادبی'), surname_changes = REPLACE(surname_changes, 'ادبون', 'ادبی') WHERE origin_tags LIKE '%ادبون%' OR surname_changes LIKE '%ادبون%'");
  run("UPDATE clans SET description = REPLACE(REPLACE(description, 'بندپی شرقی', 'بندپی'), 'بندپی غربی', 'بندپی') WHERE description LIKE '%بندپی شرقی%' OR description LIKE '%بندپی غربی%'");

  run("UPDATE members SET last_name = 'ادبی' WHERE last_name = 'ادبون'");

  // tribe links for Adabon and sub-tribes
  run('INSERT OR IGNORE INTO tribe_links (clan_a, clan_b, shared_members, note) VALUES (?, ?, ?, ?)', adabonId, jabbariId, 6, 'زیرطایفه‌ی جباری از ادبون');
  run('INSERT OR IGNORE INTO tribe_links (clan_a, clan_b, shared_members, note) VALUES (?, ?, ?, ?)', adabonId, rezaeiId, 5, 'زیرطایفه‌ی رضایی از ادبون');
  run('INSERT OR IGNORE INTO tribe_links (clan_a, clan_b, shared_members, note) VALUES (?, ?, ?, ?)', jabbariId, rezaeiId, 3, 'پیوند خواهر/برادری زیرطایفه‌ها');
  run('INSERT OR IGNORE INTO village_tribes (village_id, clan_id, is_primary) VALUES (?, ?, 1)', afraban.id, adabonId);
  run('INSERT OR IGNORE INTO village_tribes (village_id, clan_id, is_primary) VALUES (?, ?, 1)', afraban.id, jabbariId);
  run('INSERT OR IGNORE INTO village_tribes (village_id, clan_id, is_primary) VALUES (?, ?, 1)', afraban.id, rezaeiId);
}


function seedVillageGov() {
  if (get('SELECT COUNT(*) AS c FROM village_officials').c > 0) return;
  const first = ['علی', 'محمد', 'رضا', 'حسین', 'مهدی', 'حسن', 'زهرا', 'فاطمه', 'مریم', 'سکینه', 'ابراهیم', 'قاسم', 'جواد', 'اکبر'];
  const last = ['ادبی', 'بندپی', 'رضایی', 'جباری', 'بابایی', 'قلی‌پور', 'شریفی', 'خلیلی', 'رنجبر', 'نوری', 'کاویانی'];
  const villages = all('SELECT id, name FROM villages ORDER BY id');
  villages.forEach((v, i) => {
    const dehyar = `${first[(i * 3) % first.length]} ${last[(i * 5) % last.length]}`;
    const chair = `${first[(i * 3 + 1) % first.length]} ${last[(i * 5 + 2) % last.length]}`;
    const m1 = `${first[(i * 3 + 2) % first.length]} ${last[(i * 5 + 4) % last.length]}`;
    const m2 = `${first[(i * 3 + 4) % first.length]} ${last[(i * 5 + 6) % last.length]}`;
    const phone = `0911${String(2000000 + i * 137).slice(0, 7)}`;
    run('INSERT INTO village_officials (village_id, role, name, phone, email, bio) VALUES (?, ?, ?, ?, ?, ?)', v.id, 'dehyar', dehyar, phone, `dehyar.${i + 1}@bandpey.local`, 'دهیار روستا (نمونه)');
    run('INSERT INTO village_officials (village_id, role, name, phone, email, bio) VALUES (?, ?, ?, ?, ?, ?)', v.id, 'council_chair', chair, `0912${String(3000000 + i * 211).slice(0, 7)}`, `council.${i + 1}@bandpey.local`, 'رئیس شورای اسلامی روستا (نمونه)');
    run('INSERT INTO village_officials (village_id, role, name, phone, email, bio) VALUES (?, ?, ?, ?, ?, ?)', v.id, 'council_member', m1, '', '', 'عضو شورای روستا (نمونه)');
    run('INSERT INTO village_officials (village_id, role, name, phone, email, bio) VALUES (?, ?, ?, ?, ?, ?)', v.id, 'council_member', m2, '', '', 'عضو شورای روستا (نمونه)');
    run('UPDATE villages SET contact_phone = ?, contact_email = ?, website = ? WHERE id = ?', phone, `info.${i + 1}@bandpey.local`, `https://${v.name.replace(/\s/g, '-')}.bandpey.local`, v.id);
  });
  const afraban = get("SELECT id FROM villages WHERE name = 'افرابن'");
  if (afraban) {
    run("INSERT INTO village_announcements (village_id, title, body, priority) VALUES (?, ?, ?, ?)", afraban.id, 'جلسه‌ی عمومی شورای روستای افرابن', 'جلسه‌ی ماهانه‌ی شورای اسلامی و دهیاری روستای افرابن با حضور اهالی برگزار می‌شود؛ موضوع: جمع‌آوری اطلاعات طوایف و ساکنان.', 'important');
    run("INSERT INTO village_announcements (village_id, title, body, priority) VALUES (?, ?, ?, ?)", afraban.id, 'به‌روزرسانی جمعیت و خانوار', 'از اهالی محترم درخواست می‌شود اطلاعات خانوار خود را از طریق دهیاری یا سامانه به‌روزرسانی کنند.', 'normal');
  }
}


function seedVillageHierarchy() {
  if (get("SELECT COUNT(*) AS c FROM villages WHERE type = 'استان'").c > 0) return;
  // capture the pre-existing flat village rows so only those become villages of Bandpey district
  const legacyVillageIds = db.prepare("SELECT id FROM villages WHERE parent_id IS NULL AND (type IS NULL OR type = '' OR type = 'روستا')").all().map((r) => r.id);
  const ensure = (name, type, parentId, province = 'مازندران') => {
    let row = get('SELECT id FROM villages WHERE name = ? AND type = ?', name, type);
    if (row) return row.id;
    const r = run('INSERT INTO villages (name, region, population, households, description, type, parent_id, province) VALUES (?, ?, 0, 0, ?, ?, ?, ?)', name, '', `${type} ${name} در استان مازندران`, type, parentId, province);
    return Number(r.lastInsertRowid);
  };
  const province = ensure('مازندران', 'استان', null);
  const counties = ['آمل', 'بابل', 'بابلسر', 'بهشهر', 'تنکابن', 'جویبار', 'چالوس', 'رامسر', 'ساری', 'سوادکوه', 'سوادکوه شمالی', 'سیمرغ', 'عباس‌آباد', 'فریدونکنار', 'قائم‌شهر', 'کلاردشت', 'گلوگاه', 'محمودآباد', 'میاندورود', 'نکا', 'نور', 'نوشهر'];
  const countyIds = {};
  for (const c of counties) {
    const cid = ensure(c, 'شهرستان', province);
    countyIds[c] = cid;
    ensure(`بخش مرکزی ${c}`, 'بخش', cid);
    ensure(c, 'شهر', cid);
  }
  const babol = countyIds['بابل'];
  const bandpey = ensure('بخش بندپی', 'بخش', babol);
  for (const vid of legacyVillageIds) {
    run("UPDATE villages SET type = 'روستا', parent_id = ?, province = 'مازندران' WHERE id = ?", bandpey, vid);
  }
  seedMazandaranVillages();
}

// Idempotent: adds the curated Mazandaran villages (county → district → village) if missing.
// Safe to run on every startup, so older databases also receive new entries.
export function seedMazandaranVillages() {
  const findOrCreate = (name, type, parentId) => {
    const row = get('SELECT id FROM villages WHERE name = ? AND type = ? AND IFNULL(parent_id, 0) = IFNULL(?, 0)', name, type, parentId);
    if (row) return row.id;
    const r = run('INSERT INTO villages (name, region, population, households, description, type, parent_id, province) VALUES (?, ?, 0, 0, ?, ?, ?, ?)', name, '', `${type} ${name} در استان مازندران`, type, parentId, 'مازندران');
    return Number(r.lastInsertRowid);
  };
  let added = 0;
  for (const [county, districts] of Object.entries(MAZANDARAN_VILLAGES)) {
    const countyRow = get("SELECT id FROM villages WHERE name = ? AND type = 'شهرستان'", county);
    if (!countyRow) continue;
    for (const [district, villages] of Object.entries(districts)) {
      const districtName = district === 'مرکزی' ? `بخش مرکزی ${county}` : `بخش ${district}`;
      let dRow = get("SELECT id FROM villages WHERE name = ? AND type = 'بخش'", districtName);
      if (!dRow) {
        const r = run("INSERT INTO villages (name, region, population, households, description, type, parent_id, province, is_demo) VALUES (?, '', 0, 0, ?, 'بخش', ?, 'مازندران', 1)", districtName, `بخش ${district} در شهرستان ${county} استان مازندران`, countyRow.id);
        dRow = { id: Number(r.lastInsertRowid) };
        added++;
      }
      for (const v of villages) {
        if (v === county) continue;
        const exists = get("SELECT id FROM villages WHERE name = ? AND type = 'روستا' AND parent_id = ?", v, dRow.id);
        if (!exists) {
          run("INSERT INTO villages (name, region, population, households, description, type, parent_id, province, is_demo) VALUES (?, '', 0, 0, ?, 'روستا', ?, 'مازندران', 1)", v, `روستای ${v} در ${districtName} شهرستان ${county}، استان مازندران.`, dRow.id);
          added++;
        }
      }
    }
  }
  return added;
}

export function seedAll() {
  initSchema();
  tx(() => {
    seedRbac();
    seedUsers();
  });

  const clanCount = get('SELECT COUNT(*) AS c FROM clans').c;
  if (clanCount === 0) {
    const insertClan = db.prepare('INSERT INTO clans (slug, name, surname, village, region, description, color, verified) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    const insertMember = db.prepare(
      `INSERT INTO members (clan_id, code, first_name, last_name, gender, birth_date, death_date, generation, residence, occupation, bio, phone_enc, phone_hash, national_id_enc, privacy, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const insertRel = db.prepare('INSERT OR IGNORE INTO relations (clan_id, from_member, to_member, type) VALUES (?, ?, ?, ?)');
    const colors = ['#e8b56a', '#5eead4', '#fb8fb4', '#b39bfa', '#7cc4ff', '#f6c177', '#86efac'];

    tx(() => {
      for (let i = 0; i < 120; i++) {
        const region = i < 60 ? 'east' : 'west';
        const surname = SURNAMES[i];
        const village = region === 'east' ? VILLAGES_EAST[i % VILLAGES_EAST.length] : VILLAGES_WEST[(i - 60) % VILLAGES_WEST.length];
        const regionName = region === 'east' ? 'بندپی شرقی' : 'بندپی غربی';
        const large = i === 0;
        const description =
          i === 0
            ? 'طایفه‌ی نمونه‌ی پلتفرم با شجره‌نامه‌ی گسترده؛ برای نمایش کامل قابلیت‌های کاوشگر سه‌بعدی و حالت سیارک‌ها.'
            : `طایفه‌ی ${surname} از اهالی ${village} در منطقه‌ی ${regionName} بابل؛ اطلاعات این طایفه نمونه است و توسط مدیر طایفه تکمیل می‌شود.`;
        const clan = insertClan.run(`clan-${i + 1}`, `طایفه‌ی ${surname}`, surname, village, region, description, colors[i % colors.length], 1);
        const clanId = Number(clan.lastInsertRowid);
        const rng = mulberry32(1000 + i * 37);
        const tree = generateTree(clanId, surname, village, region, large, rng);
        const ids = [];
        for (const m of tree.members) {
          const res = insertMember.run(
            clanId,
            null,
            m.first_name,
            m.last_name,
            m.gender,
            m.birth_date,
            m.death_date,
            m.generation,
            m.residence,
            m.occupation,
            m.bio,
            m.phone ? encryptField(m.phone) : null,
            m.phone ? blindIndex(m.phone) : null,
            m.nid ? encryptField(m.nid) : null,
            m.privacy,
            m.status,
          );
          const mid = Number(res.lastInsertRowid);
          run('UPDATE members SET code = ? WHERE id = ?', memberCode(clanId, mid), mid);
          ids.push(mid);
        }
        for (const rel of tree.rels) {
          insertRel.run(clanId, ids[rel.from], ids[rel.to], rel.type);
        }
      }
    });
  }

  // Villages, population stats, tribe links, elders and surname-change ties
  if (get('SELECT COUNT(*) AS c FROM villages').c === 0) {
    tx(() => {
      const insertVillage = db.prepare('INSERT INTO villages (name, region, population, households, description) VALUES (?, ?, ?, ?, ?)');
      const villages = [
        ...VILLAGES_EAST.map((name) => ({ name, region: 'east' })),
        ...VILLAGES_WEST.map((name) => ({ name, region: 'west' })),
      ];
      villages.forEach((v, i) => {
        const population = 2400 + ((i * 1373) % 11800);
        insertVillage.run(v.name, v.region, population, Math.round(population / 4.2), `روستای ${v.name} در ${v.region === 'east' ? 'بندپی شرقی' : 'بندپی غربی'} بابل؛ جمعیت و طوایف ساکن آن اطلاعات نمونه هستند.`);
      });
      const vid = Object.fromEntries(db.prepare('SELECT id, name FROM villages').all().map((r) => [r.name, r.id]));
      run('UPDATE clans SET village_id = (SELECT id FROM villages WHERE villages.name = clans.village)');
      const allClans = db.prepare('SELECT id, village, surname FROM clans ORDER BY id').all();
      const vt = db.prepare('INSERT OR IGNORE INTO village_tribes (village_id, clan_id, is_primary) VALUES (?, ?, 1)');
      const link = db.prepare('INSERT OR IGNORE INTO tribe_links (clan_a, clan_b, shared_members, note) VALUES (?, ?, ?, ?)');
      const elderUpdate = db.prepare('UPDATE clans SET elders = ?, surname_changes = ? WHERE id = ?');
      allClans.forEach((c) => {
        vt.run(vid[c.village], c.id);
        const founders = db.prepare('SELECT id FROM members WHERE clan_id = ? AND generation <= 1 LIMIT 3').all(c.id).map((m) => m.id);
        const alternates = c.id % 7 === 0 ? JSON.stringify([SURNAMES[(c.id + 11) % SURNAMES.length], SURNAMES[(c.id + 29) % SURNAMES.length]]) : '[]';
        elderUpdate.run(JSON.stringify(founders), alternates, c.id);
      });
      for (let i = 0; i < allClans.length - 1; i++) {
        const a = allClans[i].id, b = allClans[i + 1].id;
        link.run(Math.min(a, b), Math.max(a, b), 2 + ((i * 7) % 11), 'نیای مشترک و پیوند ازدواج میان دو طایفه (داده‌ی نمونه)');
      }
      for (let i = 0; i < 60; i++) {
        const a = allClans[i].id, b = allClans[i + 60].id;
        link.run(Math.min(a, b), Math.max(a, b), 1 + ((i * 5) % 7), 'پیوند فامیلی میان بندپی شرقی و غربی (داده‌ی نمونه)');
      }
    });
  }

  // CMS pages + announcements + settings
  const pageCount = get('SELECT COUNT(*) AS c FROM pages').c;
  if (pageCount === 0) {
    const admin = get('SELECT id FROM users WHERE email = ?', 'admin@nasab.local');
    const pages = [
      ['about-bandpey', 'درباره‌ی طوایف بندپی', 'بندپی بابل؛ سرزمین طوایف ریشه‌دار و فرهنگ مهمان‌نوازی.', 'بندپی از مناطق تاریخی شهرستان بابل در استان مازندران است. مردم این منطقه به کشاورزی، باغداری، دامداری و صنایع دستی شهرت دارند و پیوندهای خویشاوندی در میان طوایف آن‌ها سرمایه‌ی اجتماعی ارزشمندی است.\n\nپلتفرم «نَسَب بندپی» با هدف ثبت، حفظ و پژوهش شجره‌نامه‌ی بیش از ۱۰۰ طایفه‌ی این منطقه ساخته شده است تا نسل‌های آینده بتوانند ریشه‌ها و پیوندهای خانوادگی خود را بشناسند.', 'published', null],
      ['guide-register', 'راهنمای ثبت و تأیید اطلاعات', 'چگونه اطلاعات فردی را ثبت، تکمیل و تأیید کنیم؟', '۱) مدیر طایفه یا ویرایشگر از طریق پنل مدیریت وارد بخش «اعضا» می‌شود.\n۲) اطلاعات پایه (نام، نام خانوادگی، تاریخ تولد/فوت، نسل، والدین و همسر) را ثبت می‌کند.\n۳) اطلاعات حساس مانند شماره تماس و کد ملی به‌صورت رمزنگاری‌شده ذخیره می‌شود و فقط برای نقش‌های مجاز نمایش داده می‌شود.\n۴) تأییدکننده صحت اطلاعات را بررسی و وضعیت عضو را «تأییدشده» می‌کند.\n۵) هر تغییر در «لاگ ممیزی» ثبت می‌شود.', 'published', null],
      ['privacy-security', 'حریم خصوصی و امنیت داده‌ها', 'داده‌های خانوادگی شما چگونه محافظت می‌شود؟', 'اطلاعات هویتی حساس با الگوریتم AES-256-GCM رمزنگاری می‌شوند. گذرواژه‌ها با scrypt هش می‌شوند و نشست‌ها با توکن‌های کوتاه‌عمر و توکن بازآفرینی چرخشی محافظت می‌شوند. دسترسی به اطلاعات هر طایفه بر اساس نقش و دامنه‌ی طایفه کنترل می‌شود و همه‌ی اقدامات مدیریتی در لاگ ممیزی ثبت می‌گردد.\n\nدر استقرار تولیدی، ارتباطات با TLS محافظت می‌شود، از پایگاه داده‌ی PostgreSQL با پشتیبان‌گیری خودکار و رمزنگاری‌شده استفاده می‌شود و کلیدهای رمزنگاری در سامانه‌ی مدیریت راز (KMS/Vault) نگهداری می‌شوند.', 'published', null],
      ['clan-1-history', 'پیشینه‌ی طایفه‌ی نمونه', 'نگاهی به شجره‌نامه‌ی نمایشی طایفه‌ی اول.', 'این طایفه به‌عنوان طایفه‌ی نمایشی پلتفرم انتخاب شده و شامل چند نسل از یک خانواده‌ی گسترده است. مدیران می‌توانند این محتوا را ویرایش کنند و پیشینه‌ی واقعی هر طایفه را ثبت نمایند.', 'published', 1],
    ];
    for (const p of pages) {
      run('INSERT INTO pages (slug, title, excerpt, body, status, clan_id, author_id) VALUES (?, ?, ?, ?, ?, ?, ?)', p[0], p[1], p[2], p[3], p[4], p[5], admin.id);
    }
  }
  const notifCount = get('SELECT COUNT(*) AS c FROM notifications').c;
  if (notifCount === 0) {
    const admin = get('SELECT id FROM users WHERE email = ?', 'admin@nasab.local');
    const items = [
      ['آغاز به کار پلتفرم جامع طوایف بندپی', 'پلتفرم نَسَب بندپی با پشتیبانی از بیش از ۱۰۰ طایفه‌ی بندپی بابل راه‌اندازی شد. مدیران طوایف می‌توانند اطلاعات اعضای طایفه‌ی خود را ثبت و تکمیل کنند.', 'all', null, null, null, 'important'],
      ['فراخوان تکمیل اطلاعات اعضا', 'از مدیران و تأییدکنندگان طوایف دعوت می‌شود اطلاعات اعضای دارای وضعیت «در انتظار تأیید» را بررسی و تکمیل کنند.', 'all', null, null, null, 'normal'],
      ['کارگاه آموزشی مدیران طوایف', 'کارگاه آنلاین آشنایی با پنل مدیریت، کنترل دسترسی‌ها و پشتیبان‌گیری هفته‌ی آینده برگزار می‌شود.', 'role', null, 'clan_admin', null, 'normal'],
    ];
    for (const n of items) {
      run('INSERT INTO notifications (title, body, audience, clan_id, role_key, user_id, priority, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)', n[0], n[1], n[2], n[3], n[4], n[5], n[6], admin.id);
    }
  }
  run("INSERT OR IGNORE INTO settings (key, value) VALUES ('platform_name', 'نَسَب بندپی')");
  run("INSERT OR IGNORE INTO settings (key, value) VALUES ('asteroid_default', '1')");
  run("INSERT OR IGNORE INTO settings (key, value) VALUES ('seed_version', '1')");
  seedV13();
  seedVillageGov();
  seedVillageHierarchy();
  seedTickets();
  seedActiveUsers();
  // v1.13: scrub legacy east/west region data and wording from the seeded dataset
  try {
    run("UPDATE clans SET region = ''");
    run("UPDATE villages SET region = ''");
    for (const tbl of ['clans', 'villages']) {
      run(`UPDATE ${tbl} SET description = REPLACE(REPLACE(REPLACE(description, 'بندپی شرقی', 'بندپی'), 'بندپی غربی', 'بندپی'), 'بندپی شرق و غرب', 'بندپی')`);
    }
    run("UPDATE clans SET origin_tags = REPLACE(REPLACE(origin_tags, 'بندپی شرقی', 'بندپی'), 'بندپی غربی', 'بندپی')");
    run("UPDATE clans SET residence_tags = REPLACE(REPLACE(residence_tags, 'بندپی شرقی', 'بندپی'), 'بندپی غربی', 'بندپی')");
    run("UPDATE places SET province = 'بندپی' WHERE province IN ('بندپی شرقی','بندپی غربی')");
    // v1.14: also scrub seeded pages and notifications
    for (const tbl of ['pages', 'notifications']) {
      run(`UPDATE ${tbl} SET title = REPLACE(REPLACE(REPLACE(title, 'بندپی شرقی و غربی', 'بندپی'), 'بندپی شرقی', 'بندپی'), 'بندپی غربی', 'بندپی')`);
    }
    run("UPDATE pages SET excerpt = REPLACE(REPLACE(REPLACE(excerpt, 'بندپی شرقی و غربی', 'بندپی'), 'بندپی شرقی', 'بندپی'), 'بندپی غربی', 'بندپی'), body = REPLACE(REPLACE(REPLACE(REPLACE(body, 'بندپی شرقی و غربی', 'بندپی'), 'بندپی شرقی', 'بندپی'), 'بندپی غربی', 'بندپی'), 'این دو منطقه', 'این منطقه')");
    run("UPDATE notifications SET body = REPLACE(REPLACE(REPLACE(body, 'بندپی شرقی و غربی', 'بندپی'), 'بندپی شرقی', 'بندپی'), 'بندپی غربی', 'بندپی')");
    // v1.14: member residences and tribe-link notes were still carrying the legacy wording
    run("UPDATE members SET residence = REPLACE(REPLACE(REPLACE(residence, 'بندپی شرقی و غربی', 'بندپی'), 'بندپی شرقی', 'بندپی'), 'بندپی غربی', 'بندپی') WHERE residence LIKE '%بندپی شرق%' OR residence LIKE '%بندپی غرب%'");
    run("UPDATE tribe_links SET note = REPLACE(REPLACE(REPLACE(note, 'بندپی شرقی و غربی', 'بندپی'), 'بندپی شرقی', 'بندپی'), 'بندپی غربی', 'بندپی') WHERE note LIKE '%بندپی شرق%' OR note LIKE '%بندپی غرب%'");
  } catch { /* ignore */ }
  // v1.24: every row created by the seed is demo/test data — label it clearly
  try {
    run('UPDATE clans SET is_demo = 1');
    run('UPDATE members SET is_demo = 1');
    run('UPDATE villages SET is_demo = 1');
  } catch { /* ignore */ }
  run("INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded', datetime('now'))");
}

export function ensureSeeded() {
  // v1.21 startup fast path: schema creation is handled by initSchema() (itself version-gated),
  // and the idempotent "extras" (curated villages, tickets, demo activity) run only once and are
  // then remembered in meta.seeded_extras — so warm boots do just a couple of tiny queries.
  let seeded = null;
  try {
    seeded = get("SELECT value FROM meta WHERE key = 'seeded'");
  } catch {
    seeded = null;
  }
  // v1.24: an existing database may have been wiped of its demo clans (production data) while the
  // bootstrap accounts remain — make sure they still exist so nobody is locked out after an update.
  if (seeded) {
    try { seedRbac(); seedUsers(); } catch { /* ignore */ }
  }
  const users = seeded ? get('SELECT COUNT(*) AS c FROM users').c : 0;
  if (!seeded || users === 0) {
    initSchema();
    seedAll();
    run("INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded_extras', datetime('now'))");
    return true;
  }
  const extras = get("SELECT value FROM meta WHERE key = 'seeded_extras'");
  if (!extras) {
    try { seedMazandaranVillages(); } catch { /* ignore */ }
    try { seedTickets(); } catch { /* ignore */ }
    try { seedActiveUsers(); } catch { /* ignore */ }
    run("INSERT OR REPLACE INTO meta (key, value) VALUES ('seeded_extras', datetime('now'))");
  }
  return false;
}

// CLI: `node platform/server/seed.mjs` seeds an empty database. To reset the demo
// data, stop the server, delete platform/data/platform.db* and start again.
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('seed.mjs')) {
  initSchema();
  seedAll();
  const clans = get('SELECT COUNT(*) AS c FROM clans').c;
  const members = get('SELECT COUNT(*) AS c FROM members').c;
  const users = get('SELECT COUNT(*) AS c FROM users').c;
  console.log(`Seed complete: ${clans} clans, ${members} members, ${users} users.`);
}
