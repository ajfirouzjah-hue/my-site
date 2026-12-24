// v1.24 end-to-end checks — access-level standard, privacy reports, demo labels, SMS/login settings.
//   node scripts/v124-e2e.mjs            (PLATFORM_URL defaults to http://127.0.0.1:8796)
// Accounts come from platform/data/local-secrets.json (scripts/_creds.mjs); none are stored in the repo.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { seedPw } from './_creds.mjs';

const BASE = process.env.PLATFORM_URL || 'http://127.0.0.1:8796';
fs.mkdirSync('qa', { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'],
});
let failed = 0;
const results = [];
const check = (n, c, e = '') => { results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${e ? ' — ' + e : ''}`); if (!c) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const post = (path, body, token) => fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nasab', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
const get = (path, token) => fetch(`${BASE}${path}`, { headers: token ? { Authorization: 'Bearer ' + token } : {} });
const put = (path, body, token) => fetch(`${BASE}${path}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nasab', Authorization: 'Bearer ' + token }, body: JSON.stringify(body) });
const login = async (email) => { const r = await post('/api/auth/login', { email, password: seedPw(email) }); const d = await r.json(); return { token: d.access_token, user: d.user }; };

let smsBefore = null;
let createdUserId = null;
let createdRoleKey = 'security-test-' + Date.now();
try {
  // ---------- API: levels & guards ----------
  const health = await (await get('/api/health')).json();
  check('health reports v1.24.0', health.version === '1.24.0', health.version);
  // resolve a real public member + clan from this database (IDs differ between demo and production data)
  const clansList = await (await get('/api/clans?limit=1')).json();
  const clan0 = clansList.items && clansList.items[0] ? clansList.items[0].id : 1;
  const tree0 = await (await get('/api/clans/' + clan0 + '/tree')).json();
  const pid = Number(tree0.people && tree0.people.length ? tree0.people[0].id : 1);

  const admin = await login('admin@nasab.local');
  const editor = await login('editor@nasab.local');
  const member = await login('member@nasab.local');
  const clanAdmin = await login('clanadmin@nasab.local');
  check('creator (admin) is level 5 top with 23 permissions', admin.user.is_creator === true && admin.user.is_top === true && admin.user.level === 5 && admin.user.permissions.length === 23);
  check('editor is level 2 staff (not top, no audit/privacy)', editor.user.is_top === false && editor.user.level === 2 && !editor.user.permissions.includes('audit:read') && !editor.user.permissions.includes('privacy:read'));
  check('member is level 1 with 4 read permissions', member.user.level === 1 && member.user.permissions.length === 4 && member.user.is_top === false);
  check('clan admin is level 2', clanAdmin.user.level === 2 && clanAdmin.user.is_top === false);

  // guest: nothing private
  check('guest cannot read about (401)', (await get('/api/about')).status === 401);
  check('guest cannot read member details (401)', (await get(`/api/members/${pid}`)).status === 401);
  check('guest cannot list active users (401)', (await get('/api/active-users')).status === 401);
  check('guest cannot read privacy report (401)', (await get('/api/privacy/summary')).status === 401);
  check('guest cannot read audit log (401)', (await get('/api/audit')).status === 401);

  // member: own level only
  check('member cannot read about (403)', (await get('/api/about', member.token)).status === 403);
  check('member cannot update about (403)', (await put('/api/about', { about: { name: 'x' } }, member.token)).status === 403);
  check('member cannot read audit log (403)', (await get('/api/audit', member.token)).status === 403);
  check('member cannot read changes/audit (403)', (await get('/api/audit?action=member.update', member.token)).status === 403);
  check('member cannot read privacy report (403)', (await get('/api/privacy/summary', member.token)).status === 403);
  check('member cannot read SMS settings (403)', (await get('/api/settings/sms', member.token)).status === 403);
  check('member cannot update SMS settings (403)', (await put('/api/settings/sms', { otp_ttl: 300 }, member.token)).status === 403);
  check('member cannot create clans (403)', (await post('/api/clans', { name: 'طایفه آزمون', surname: 'آزمون', village: 'لاله‌بند' }, member.token)).status === 403);
  check('member cannot read contact messages (403)', (await get('/api/contact-messages', member.token)).status === 403);
  check('member cannot read audit CSV (403)', (await get('/api/reports/members.csv', member.token)).status === 403);
  // member: active users limited view (no contact info / actions)
  let r = await get('/api/active-users', member.token);
  let d = await r.json();
  check('member sees active users only in limited shape (no email/phone/actions)', r.status === 200 && d.detailed === false && d.users.length >= 5 && d.users.every((u) => !('email' in u) && !('phone' in u) && !('actions' in u) && !('last_login_at' in u)), JSON.stringify(Object.keys(d.users[0] || {})));
  // member: tickets limited to own tickets
  r = await get('/api/tickets?limit=100', member.token);
  d = await r.json();
  check('member ticket list contains only own tickets', r.status === 200 && d.items.length >= 1 && d.items.every((t) => t.is_creator) && d.pagination.total === d.items.length, `n=${d.items && d.items.length}`);
  r = await get('/api/tickets/meta', member.token);
  d = await r.json();
  check('member ticket meta hides recipients list', r.status === 200 && Array.isArray(d.recipients.supervisors) && d.recipients.supervisors.length === 0 && Array.isArray(d.recipients.members) && d.recipients.members.length === 0);
  // member: member details are logged and visible to privacy roles
  r = await get(`/api/members/${pid}`, member.token);
  d = await r.json();
  check('member can open member details (logged-in, logged)', r.status === 200 && d.member && d.member.id === pid && d.member.phone === null && d.member.can_edit === false);
  await post('/api/visits', { path: `/clan/${clan0}` }, member.token);

  // editor (level 2 staff): no top-level powers
  check('editor cannot read about (403)', (await get('/api/about', editor.token)).status === 403);
  check('editor cannot read audit (403)', (await get('/api/audit', editor.token)).status === 403);
  check('editor cannot read privacy report (403)', (await get('/api/privacy/summary', editor.token)).status === 403);
  check('editor cannot read SMS settings (403)', (await get('/api/settings/sms', editor.token)).status === 403);
  check('editor cannot read contact messages (403)', (await get('/api/contact-messages', editor.token)).status === 403);
  check('editor cannot edit member cards (403)', (await fetch(`${BASE}/api/members/${pid}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nasab', Authorization: 'Bearer ' + editor.token }, body: JSON.stringify({ occupation: 'تست' }) })).status === 403);
  check('editor cannot verify members (403)', (await post(`/api/members/${pid}/verify`, {}, editor.token)).status === 403);
  check('editor cannot archive members (403)', (await fetch(`${BASE}/api/members/${pid}`, { method: 'DELETE', headers: { 'X-Requested-With': 'nasab', Authorization: 'Bearer ' + editor.token } })).status === 403);
  check('editor cannot change clan details (403)', (await fetch(`${BASE}/api/clans/${clan0}/details`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nasab', Authorization: 'Bearer ' + editor.token }, body: JSON.stringify({ description: 'تست' }) })).status === 403);
  check('editor cannot export a clan (403)', (await get(`/api/clans/${clan0}/export`, editor.token)).status === 403);
  check('editor cannot create roles (403)', (await post('/api/roles', { name: 'نقش آزمایشی', key: 'tmp-role' }, editor.token)).status === 403);
  check('editor cannot assign creator role (403)', (await post('/api/users', { name: 'x', email: 'x@example.test', password: 'StrongPass1234', role_key: 'creator' }, editor.token)).status === 403);
  r = await get('/api/tickets?limit=100', editor.token);
  d = await r.json();
  check('editor ticket list is scoped to own tickets', r.status === 200 && d.items.length >= 1 && d.items.every((t) => t.is_creator));
  // editor sees active users in limited shape too
  r = await get('/api/active-users', editor.token);
  d = await r.json();
  check('editor sees active users in limited shape', r.status === 200 && d.detailed === false);

  // clan admin: manages own clan only, cannot touch members
  check('clan admin cannot edit member cards (403)', (await fetch(`${BASE}/api/members/${pid}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nasab', Authorization: 'Bearer ' + clanAdmin.token }, body: JSON.stringify({ occupation: 'تست' }) })).status === 403);
  r = await get('/api/users', clanAdmin.token);
  d = await r.json();
  check('clan admin user list is filtered to own clan', r.status === 200 && Array.isArray(d.items) && d.items.every((u) => !u.roles.some((x) => x.key === 'creator' || (x.key === 'super_admin' && x.clan_id === null))));

  // creator: full access
  r = await get('/api/about', admin.token);
  d = await r.json();
  check('creator reads about page', r.status === 200 && d.about && d.about.name.includes('امین جباری'));
  check('creator reads audit log', (await get('/api/audit?limit=5', admin.token)).status === 200);
  r = await get('/api/tickets?limit=100', admin.token);
  d = await r.json();
  check('creator sees all tickets (more than any single user)', r.status === 200 && d.pagination.total > 3 && d.items.some((t) => !t.is_creator));
  r = await get('/api/active-users', admin.token);
  d = await r.json();
  check('creator gets detailed active users (email, phone, actions)', r.status === 200 && d.detailed === true && d.users.every((u) => 'email' in u && 'actions' in u));

  // privacy reports (creator) include the member's view + visit
  r = await get('/api/privacy/member-views?limit=50', admin.token);
  d = await r.json();
  check('member-views report shows who viewed whom (member → member #1)', r.status === 200 && d.items.some((it) => it.member_id === pid && it.viewer_email === 'member@nasab.local'));
  r = await get('/api/privacy/visits?limit=50', admin.token);
  d = await r.json();
  check('visits report shows the member page visit', r.status === 200 && d.items.some((it) => it.path === `/clan/${clan0}` && it.user_email === 'member@nasab.local' && it.method === 'PAGE'));

  // security team role: created by creator, sees privacy reports only, cannot read audit/about
  // (the role key is unique per run so re-runs do not collide; it is neutralised in the finally block)
  /* createdRoleKey assigned above */
  r = await post('/api/roles', { name: 'تیم حراست آزمون ' + createdRoleKey.slice(-6), key: createdRoleKey.replace(/_/g, '-'), description: 'آزمون', permissions: ['privacy:read'] }, admin.token);
  let role = await r.json();
  if (role && role.role && role.role.key) createdRoleKey = role.role.key;
  const secEmail = `security-${Date.now()}@example.test`;
  r = await post('/api/users', { name: 'حراست آزمون', email: secEmail, password: 'StrongPass1234', role_key: createdRoleKey }, admin.token);
  let secUser = await r.json();
  if (secUser && secUser.role && secUser.role.key) createdRoleKey = secUser.role.key;
  createdUserId = secUser.user && secUser.user.id;
  check('creator creates security account', r.status === 200 && Boolean(createdUserId), `status=${r.status} role=${r.status === 200 ? 'ok' : JSON.stringify(role).slice(0, 120)}`);
  const secLogin = await post('/api/auth/login', { email: secEmail, password: 'StrongPass1234' }); const secData = await secLogin.json(); const sec = { token: secData.access_token, user: secData.user };
  check('security user is level 3 with privacy:read only', sec.user.is_security === true && sec.user.level === 3 && sec.user.permissions.length === 1 && sec.user.permissions[0] === 'privacy:read');
  check('security team reads privacy summary', (await get('/api/privacy/summary', sec.token)).status === 200);
  check('security team reads member-views', (await get('/api/privacy/member-views?limit=5', sec.token)).status === 200);
  check('security team gets detailed active users', (await (await get('/api/active-users', sec.token)).json()).detailed === true);
  check('security team cannot read about page (403)', (await get('/api/about', sec.token)).status === 403);
  check('security team cannot read audit log (403)', (await get('/api/audit', sec.token)).status === 403);
  check('security team cannot read SMS settings (403)', (await get('/api/settings/sms', sec.token)).status === 403);
  // assigning the creator role is reserved for the creator
  check('super-less staff cannot grant creator role', (await post('/api/users', { name: 'y', email: 'y@example.test', password: 'StrongPass1234', role_key: 'creator' }, editor.token)).status === 403);

  // demo labels
  r = await get(`/api/clans/${clan0}`, admin.token);
  d = await r.json();
  check('seeded clan carries is_demo', d.clan.is_demo === true);
  r = await get(`/api/clans/${clan0}/members`, admin.token);
  d = await r.json();
  check('seeded members carry is_demo and can_edit (creator)', d.items.every((m) => m.is_demo === true) && d.can_edit === true);
  const clanAdminClan = (clanAdmin.user.clan_ids && clanAdmin.user.clan_ids[0]) || clan0;
  r = await get(`/api/clans/${clanAdminClan}/members`, clanAdmin.token);
  d = await r.json();
  check('members listing for clan admin is read-only (can_edit false)', r.status === 200 && d.can_edit === false);

  // SMS / login settings: defaults and save round-trip
  r = await get('/api/settings/sms', admin.token);
  d = await r.json();
  smsBefore = d.settings;
  check('SMS settings: webhook empty, api key not set, OTP test mode off', d.settings.webhook_url === '' && d.settings.api_key_set === false && d.settings.otp_debug === false && d.settings.otp_ttl >= 60);
  r = await put('/api/settings/sms', { otp_ttl: 300, sender: '+98300000', api_key: 'test-key-123' }, admin.token);
  d = await r.json();
  check('SMS settings save (key stored, not echoed)', r.status === 200 && d.settings.api_key_set === true && d.settings.sender === '+98300000' && !('api_key' in d.settings) && d.settings.otp_ttl === 300);
  r = await put('/api/settings/sms', { sender: smsBefore.sender || '', clear_api_key: true, otp_ttl: smsBefore.otp_ttl, otp_debug: false }, admin.token);
  d = await r.json();
  check('SMS settings restored', r.status === 200 && d.settings.api_key_set === false && d.settings.otp_debug === false);

  // ---------- UI ----------
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fa-IR' });
  await ctx.addInitScript(() => {
    try { if (!localStorage.getItem('nasab-family-v1')) localStorage.setItem('nasab-family-v1', JSON.stringify({ state: { theme: 'galaxy', displayMode: 'asteroids', autoRotate: false }, version: 1 })); } catch { /* ignore */ }
  });
  const page = await ctx.newPage();
  const errors = [];
  const httpErrors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('response', (r) => { if (r.status() >= 400) httpErrors.push(r.status() + ' ' + r.request().method() + ' ' + r.url().replace(BASE, '').slice(0, 120)); });
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('Failed to load resource')) errors.push('console: ' + m.text().slice(0, 160)); });
  const waitP = (ms) => page.waitForTimeout(ms);
  const uiLogin = async (email) => {
    await page.goto(`${BASE}/#/login`, { waitUntil: 'domcontentloaded' });
    await page.waitForSelector('.pf-login-card input[type="password"]', { timeout: 15000 });
    await page.locator('.pf-login-card input[type="email"], .pf-login-card input[name="email"], .pf-login-card input[type="text"]').first().fill(email);
    await page.locator('.pf-login-card input[type="password"]').fill(seedPw(email));
    await page.locator('.pf-login-card button[type="submit"]').click();
    await waitP(1500);
  };
  const uiLogout = async () => {
    await page.evaluate(() => { try { localStorage.clear(); sessionStorage.clear(); } catch { /* ignore */ } });
    await ctx.clearCookies();
  };

  // guest: «درباره سازنده» is not in the nav, and the route is denied
  await page.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded' });
  await waitP(1200);
  let navLinks = await page.locator('.pf-nav-links a').allInnerTexts();
  check('guest nav has no «درباره سازنده» link', !navLinks.some((t) => t.includes('درباره سازنده')), navLinks.join(' | '));
  await page.goto(`${BASE}/#/about`, { waitUntil: 'domcontentloaded' });
  await waitP(1200);
  const guestAbout = await page.locator('.pf-shell, .pf-page, main').first().innerText().catch(() => '');
  check('guest opening #/about sees the restricted panel, not the creator page', guestAbout.includes('دسترسی محدود') && !guestAbout.includes('تمامی حقوق برای امین جباری'), guestAbout.slice(0, 120).replace(/\n/g, ' '));

  // member: no admin button, no about link, limited active-users view, ticket scope, demo badges
  await uiLogin('member@nasab.local');
  await page.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded' });
  await waitP(1200);
  navLinks = await page.locator('.pf-nav-links a').allInnerTexts();
  check('member nav has no «درباره سازنده» link', !navLinks.some((t) => t.includes('درباره سازنده')));
  check('member nav has no «پنل مدیریت» button', (await page.locator('.pf-nav button, .pf-nav a').filter({ hasText: 'پنل مدیریت' }).count()) === 0);
  await page.goto(`${BASE}/#/active-users`, { waitUntil: 'domcontentloaded' });
  await waitP(1500);
  const memberAu = await page.locator('main, .pf-page').first().innerText().catch(() => '');
  check('member active-users page shows privacy note and no contact details', memberAu.includes('فقط برای مدیر کل، سازنده و تیم حراست') && !memberAu.includes('admin@nasab.local'));
  await page.goto(`${BASE}/#/admin`, { waitUntil: 'domcontentloaded' });
  await waitP(1200);
  const memberAdmin = await page.locator('main, .pf-page, body').first().innerText().catch(() => '');
  check('member is denied the admin panel', memberAdmin.includes('دسترسی مدیریتی ندارید') || memberAdmin.includes('دسترسی محدود'), memberAdmin.slice(0, 100).replace(/\n/g, ' '));
  await page.goto(`${BASE}/#/clans`, { waitUntil: 'domcontentloaded' });
  await waitP(1500);
  check('clans page shows the «داده‌ی تست» badge for seeded clans', (await page.locator('.pf-badge-demo').count()) > 0);
  check('clans page hides new-clan / ethnicity buttons for member', (await page.locator('.pf-toolbar button').filter({ hasText: 'طایفه‌ی جدید' }).count()) === 0);
  await uiLogout();

  // creator: sees about link, admin tabs incl. privacy + sms, demo badges
  await uiLogin('admin@nasab.local');
  await page.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded' });
  await waitP(1200);
  navLinks = await page.locator('.pf-nav-links a').allInnerTexts();
  check('creator nav shows «درباره سازنده»', navLinks.some((t) => t.includes('درباره سازنده')));
  await page.goto(`${BASE}/#/about`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-about-page', { timeout: 15000 });
  await waitP(500);
  check('creator opens the about page', (await page.locator('.pf-about-page').innerText()).includes('امین جباری'));
  await page.goto(`${BASE}/#/admin/privacy`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-privacy', { timeout: 15000 });
  await waitP(1500);
  const privacyText = await page.locator('.pf-privacy').innerText();
  check('creator sees privacy report with member views table', privacyText.includes('بازدید اعضا') && privacyText.includes('member@nasab.local') && privacyText.includes('بازدید صفحه‌ها'));
  await page.locator('.pf-tabs button').filter({ hasText: 'بازدید صفحه‌ها' }).click();
  await waitP(800);
  // filter by the member user and search for the clan path (visits list is newest-first and paginated)
  const userSel = page.locator('.pf-privacy select[aria-label]');
  const opts = await userSel.locator('option').allInnerTexts();
  const memberOpt = opts.find((o) => o.includes('member@nasab.local'));
  let visitsText = '';
  if (memberOpt) { await userSel.selectOption({ label: memberOpt }); await waitP(900); }
  await page.locator('.pf-privacy input[aria-label]').first().fill(`/clan/${clan0}`);
  await page.locator('.pf-privacy .pf-search-box button').first().click();
  await waitP(1200);
  visitsText = await page.locator('.pf-privacy').innerText();
  check(`visits tab lists /clan/${clan0} visit by member`, Boolean(memberOpt) && visitsText.includes(`/clan/${clan0}`) && visitsText.includes('member@nasab.local'));
  await page.screenshot({ path: 'qa/v124-privacy.png', fullPage: false });
  await page.goto(`${BASE}/#/admin/sms`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-sms-settings', { timeout: 15000 });
  await waitP(1200);
  const smsText = await page.locator('.pf-sms-settings').innerText();
  check('creator sees SMS/login settings panel with status table', smsText.includes('پنل پیامکی') && smsText.includes('وضعیت فعلی ورود و پیامک') && smsText.includes('کد یک‌بارمصرف') && smsText.includes('گوگل'));
  await page.screenshot({ path: 'qa/v124-sms.png', fullPage: false });
  const adminNav = await page.locator('.pf-admin-nav').innerText();
  check('creator admin nav includes privacy, sms, audit tabs', adminNav.includes('حریم خصوصی و بازدیدها') && adminNav.includes('تنظیمات ورود و پنل پیامک') && adminNav.includes('لاگ ممیزی'));
  await uiLogout();

  // editor: staff panel without top-level tabs
  await uiLogin('editor@nasab.local');
  await page.goto(`${BASE}/#/admin`, { waitUntil: 'domcontentloaded' });
  await waitP(1500);
  const editorNav = await page.locator('.pf-admin-nav').innerText();
  check('editor admin nav has no privacy/sms/audit/about tabs', !editorNav.includes('حریم خصوصی و بازدیدها') && !editorNav.includes('لاگ ممیزی') && !editorNav.includes('تنظیمات ورود و پنل پیامک') && !editorNav.includes('درباره سازنده'), editorNav.replace(/\n/g, ' | '));
  await page.goto(`${BASE}/#/admin/audit`, { waitUntil: 'domcontentloaded' });
  await waitP(1200);
  const editorDenied = await page.locator('main, body').first().innerText();
  check('editor directly opening #/admin/audit is denied', editorDenied.includes('دسترسی مدیریتی ندارید') || editorDenied.includes('دسترسی محدود') || editorDenied.includes('مجوز ندارید'));
  await uiLogout();

  check('no uncaught page errors during UI checks', errors.filter((e) => !e.includes('401') && !e.includes('403')).length === 0, errors.slice(0, 3).join(' || ') + ' || http: ' + httpErrors.join(' | '));
} catch (err) {
  check('unexpected error', false, err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : String(err));
} finally {
  try { if (smsBefore) { const a = await login('admin@nasab.local'); await put('/api/settings/sms', { webhook_url: smsBefore.webhook_url || '', sender: smsBefore.sender || '', otp_ttl: smsBefore.otp_ttl, otp_debug: Boolean(smsBefore.otp_debug) }, a.token); } } catch { /* ignore */ }
  try { if (createdUserId) { const a = await login('admin@nasab.local'); await fetch(`${BASE}/api/users/${createdUserId}`, { method: 'DELETE', headers: { 'X-Requested-With': 'nasab', Authorization: 'Bearer ' + a.token } }); } } catch { /* ignore */ }
  // NOTE: roles have no delete endpoint by design — the temporary role is neutralised by removing all its permissions.
  try { if (createdRoleKey) { const a = await login('admin@nasab.local'); await fetch(`${BASE}/api/roles/${encodeURIComponent(createdRoleKey)}/permissions`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nasab', Authorization: 'Bearer ' + a.token }, body: JSON.stringify({ permissions: [] }) }); } } catch { /* ignore */ }
  await browser.close();
}
console.log(results.join('\n'));
console.log(`\nSUMMARY: ${results.length - failed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
