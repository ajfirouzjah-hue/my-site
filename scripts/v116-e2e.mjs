// v1.16 end-to-end checks: main galaxy restored, flat clan galaxies (unit-tested),
// About Us page + contact form, advanced support ticket system, villages page removed.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { seedPw } from './_creds.mjs';

const BASE = process.env.PLATFORM_URL || 'http://127.0.0.1:8787';
fs.mkdirSync('qa', { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'],
});
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fa-IR' })).newPage();
const results = [];
let failed = 0;
const check = (n, c, e = '') => { results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${e ? ' — ' + e : ''}`); if (!c) failed++; };
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 160)); });
const wait = (ms) => page.waitForTimeout(ms);
const post = (path, body, token) => fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nasab', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
const patch = (path, body, token) => fetch(`${BASE}${path}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nasab', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
const login = async (email) => (await (await post('/api/auth/login', { email, password: seedPw(email) })).json()).access_token;

try {
  // ---------- meta + restored main galaxy ----------
  const meta = await (await fetch(`${BASE}/api/meta`)).json();
  const mv = String(meta.version).split('.').map(Number);
  check('meta reports version 1.16+', mv[0] === 1 && mv[1] >= 16, meta.version);
  const gx = await (await fetch(`${BASE}/api/galaxy`)).json();
  const clanById = new Map(gx.clans.map((c) => [c.id, c]));
  check('main galaxy restored: stars carry varied heights again', gx.clans.length > 100 && new Set(gx.clans.map((c) => c.y)).size > 20);
  const ringPlanets = gx.planets.filter((p) => { const c = clanById.get(p.clan_id); return c && (p.y !== c.y || p.z !== c.z) && Math.hypot(p.x - c.x, p.z - c.z) > 0.4; });
  check('main galaxy restored: planets orbit their stars in scattered rings', gx.planets.length > 1000 && ringPlanets.length > 900, `ring=${ringPlanets.length}/${gx.planets.length}`);

  // ---------- villages API still available, page removed later in UI ----------
  const places = (await (await fetch(`${BASE}/api/villages`)).json()).items;
  check('villages API still serves 181 places (data kept for other modules)', places.length >= 181, `n=${places.length}`);

  // ---------- tickets meta ----------
  const tm = await (await fetch(`${BASE}/api/tickets/meta`)).json();
  check('tickets meta: categories, departments, priorities, statuses', tm.categories.length >= 6 && tm.departments.length >= 5 && tm.priorities.length === 4 && tm.statuses.map((s) => s.key).join(',') === 'open,in_review,closed');
  check('tickets meta: supervisors and members recipients', tm.recipients.supervisors.length >= 1 && tm.recipients.members.length >= 4 && tm.recipients.members.every((m) => !('email' in m)));
  const adminId = (await (await fetch(`${BASE}/api/auth/me`, { headers: { Authorization: 'Bearer ' + (await login('admin@nasab.local', seedPw('admin@nasab.local'))) } })).json()).user.id;

  // ---------- ticket flow (member → department / supervisor / member) ----------
  const memberTok = await login('member@nasab.local', seedPw('member@nasab.local'));
  const adminTok = await login('admin@nasab.local', seedPw('admin@nasab.local'));
  const verifier = tm.recipients.members.find((m) => m.name.includes('تأییدکننده'));
  const suffix = Date.now().toString().slice(-5);
  const subject = `تیکت آزمون ${suffix}`;
  let r = await post('/api/tickets', { subject, category: 'account', recipient_type: 'department', department: 'support', priority: 'high', message: 'متن آزمایشی تیکت برای بخش پشتیبانی فنی.' }, memberTok);
  const created = (await r.json()).ticket;
  check('member creates ticket for a department', r.status === 200 && created && /^TK-\d{6}$/.test(created.code) && created.status === 'open' && created.recipient_name === 'پشتیبانی فنی' && created.messages.length === 2, JSON.stringify({ s: r.status, code: created?.code, rec: created?.recipient_name }));
  r = await post('/api/tickets', { subject: `تیکت سرپرست ${suffix}`, category: 'genealogy', recipient_type: 'supervisor', priority: 'normal', message: 'پیام آزمایشی به همه‌ی سرپرستان.' }, memberTok);
  const supTicket = (await r.json()).ticket;
  check('member creates ticket for supervisors', r.status === 200 && supTicket.recipient_type === 'supervisor' && supTicket.recipient_name.includes('سرپرستان'));
  r = await post('/api/tickets', { subject: `تیکت عضو ${suffix}`, category: 'content', recipient_type: 'member', recipient_user_id: verifier.id, priority: 'low', message: 'پیام آزمایشی به یک عضو پلتفرم.' }, memberTok);
  const memTicket = (await r.json()).ticket;
  check('member creates ticket for another member', r.status === 200 && memTicket.recipient_type === 'member' && memTicket.recipient_name.includes(verifier.name));
  r = await post('/api/tickets', { subject: 'تیکت به خود', category: 'other', recipient_type: 'member', recipient_user_id: (await (await fetch(`${BASE}/api/auth/me`, { headers: { Authorization: 'Bearer ' + memberTok } })).json()).user.id, message: 'نمی‌توانم به خودم تیکت بزنم.' }, memberTok);
  check('ticket to self rejected (400)', r.status === 400);
  r = await post('/api/tickets', { subject: 'بدون ورود', category: 'other', department: 'support', message: 'بدون احراز هویت' });
  check('creating a ticket requires login (401)', r.status === 401);

  let list = await (await fetch(`${BASE}/api/tickets?limit=50`, { headers: { Authorization: 'Bearer ' + memberTok } })).json();
  const memberSubjects = list.items.map((t) => t.subject);
  check('member sees own tickets and not unrelated ones', memberSubjects.includes(subject) && !memberSubjects.some((s) => s.includes('پیشنهاد افزودن راهنمای تصویری')));
  list = await (await fetch(`${BASE}/api/tickets?limit=100`, { headers: { Authorization: 'Bearer ' + adminTok } })).json();
  check('admin sees seeded + new tickets', list.items.length >= 6 && list.items.some((t) => t.code === 'TK-000001') && list.items.some((t) => t.subject === subject), `n=${list.items.length}`);

  // admin replies → in_review
  r = await post(`/api/tickets/${created.id}/messages`, { body: 'پاسخ کارشناس پشتیبانی به تیکت آزمایشی.' }, adminTok);
  let t = (await r.json()).ticket;
  check('staff reply moves ticket to in_review with history entries', r.status === 200 && t.status === 'in_review' && t.messages.some((m) => m.author_role === 'staff') && t.messages.some((m) => m.author_role === 'system' && m.body.includes('در حال بررسی')), t.status);
  // admin manages priority/category/assignee/status
  r = await patch(`/api/tickets/${created.id}`, { priority: 'urgent', category: 'report', assigned_to: adminId }, adminTok);
  t = (await r.json()).ticket;
  check('ticket priority/category/assignee updated with system log', r.status === 200 && t.priority === 'urgent' && t.category === 'report' && t.assigned_to === adminId && t.messages.filter((m) => m.author_role === 'system').length >= 4);
  r = await patch(`/api/tickets/${created.id}`, { status: 'closed' }, adminTok);
  t = (await r.json()).ticket;
  check('ticket closed by staff', r.status === 200 && t.status === 'closed' && Boolean(t.closed_at));
  // creator replies on closed → reopen
  r = await post(`/api/tickets/${created.id}/messages`, { body: 'پیگیری مجدد فرستنده پس از بسته‌شدن تیکت.' }, memberTok);
  t = (await r.json()).ticket;
  check('creator reply reopens a closed ticket', r.status === 200 && t.status === 'open' && t.messages.some((m) => m.body.includes('بازگشایی شد')));
  // member cannot assign/change department
  r = await patch(`/api/tickets/${created.id}`, { assigned_to: null }, memberTok);
  check('member cannot assign tickets (403)', r.status === 403);

  // ---------- contact messages (About form) ----------
  const cname = `آزمون تماس ${suffix}`;
  r = await post('/api/contact-messages', { name: cname, email: 'contact-test@example.com', phone: '09120000000', subject: 'درخواست همکاری', message: 'متن پیام آزمایشی فرم ارتباط با مدیر سایت.' });
  check('public contact form message accepted', r.status === 200 && (await r.json()).ok === true);
  r = await post('/api/contact-messages', { name: 'ایمیل نادرست', email: 'not-an-email', message: 'متن آزمایشی' });
  check('contact form rejects invalid email (400)', r.status === 400);
  r = await fetch(`${BASE}/api/contact-messages`);
  check('contact messages list requires login (401)', r.status === 401);
  r = await fetch(`${BASE}/api/contact-messages`, { headers: { Authorization: 'Bearer ' + memberTok } });
  check('member cannot list contact messages (403)', r.status === 403);
  let cms = await (await fetch(`${BASE}/api/contact-messages`, { headers: { Authorization: 'Bearer ' + adminTok } })).json();
  const cm = cms.items.find((m) => m.name === cname);
  check('admin sees contact messages', Boolean(cm) && cms.new_count >= 1);
  if (cm) {
    r = await patch(`/api/contact-messages/${cm.id}`, { status: 'read' }, adminTok);
    check('admin marks contact message as read', r.status === 200);
  }

  // ---------- UI: navigation, removed pages, About page ----------
  await page.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded' });
  await wait(900);
  const navLinks = await page.locator('.pf-nav-links a').allInnerTexts();
  const navHrefs = await page.locator('.pf-nav-links a').evaluateAll((els) => els.map((e) => e.getAttribute('href')));
  check('nav no longer has villages; adds support and about', !navLinks.some((t) => t.includes('روستاها')) && navHrefs.includes('#/tickets') && navHrefs.includes('#/about'), navLinks.join(' | '));
  for (const route of ['/villages', '/village/41']) {
    await page.goto(`${BASE}/#${route}`, { waitUntil: 'domcontentloaded' });
    await wait(800);
    check(`removed route ${route} shows not-found`, (await page.locator('.pf-notfound').count()) === 1 && (await page.locator('.pf-village-card, .pf-village-page').count()) === 0);
  }
  await page.goto(`${BASE}/#/dispersion`, { waitUntil: 'domcontentloaded' });
  await wait(1600);
  check('dispersion page still works standalone', (await page.locator('.pf-page').count()) === 1 && (await page.locator('.pf-page').innerText()).includes('پراکندگی جمعیت در'));

  await page.goto(`${BASE}/#/about`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-about-page', { timeout: 10000 });
  await wait(500);
  const aboutText = await page.locator('.pf-about-page').innerText();
  const mustHave = ['امین جباری فیروزجاه', '09116403900', '09034064377', 'a.j.firouzjah@gmail.com', 'گرافیک', 'فتوگرافیک', 'عکاسی', 'هنر', 'چاپ', 'تبلیغات', 'طراحی UI بازی', 'آموزش و پرورش', 'بازی‌سازی', 'شهربازی', 'سایت فروشگاهی', 'صفحات وب'];
  const missing = mustHave.filter((w) => !aboutText.includes(w));
  check('About page contains full bio and contact info', missing.length === 0, missing.join(', '));
  await page.locator('.pf-about-contact-form input').nth(0).fill('بیننده آزمون');
  await page.locator('.pf-about-contact-form input[type="email"]').fill('viewer@example.com');
  await page.locator('.pf-about-contact-form input').nth(3).fill('موضوع آزمون فرم');
  await page.locator('.pf-about-contact-form textarea').fill('پیام آزمایشی از فرم ارتباط با مدیر سایت در صفحه درباره ما.');
  await page.locator('.pf-about-contact-form button[type="submit"]').click();
  await wait(1200);
  check('About contact form submits and shows success note', (await page.locator('.pf-about-success').count()) === 1 && (await page.locator('.pf-about-success').innerText()).includes('ثبت شد'));
  await page.screenshot({ path: 'qa/v116-about.png', fullPage: false });

  // ---------- UI: member ticket flow ----------
  await page.goto(`${BASE}/#/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-login-card');
  await page.locator('.pf-login-card input[type="email"]').fill('member@nasab.local');
  await page.locator('.pf-login-card input[type="password"]').fill(seedPw('member@nasab.local'));
  await page.locator('.pf-login-card button[type=submit]').click();
  await wait(1400);
  await page.goto(`${BASE}/#/tickets`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-ticket-card', { timeout: 12000 });
  check('tickets page lists member tickets', (await page.locator('.pf-ticket-card').count()) >= 3, `cards=${await page.locator('.pf-ticket-card').count()}`);
  await page.locator('button', { hasText: 'ثبت تیکت جدید' }).click();
  await page.waitForSelector('#ticket-new-form');
  const uiSubject = `تیکت رابط کاربری ${suffix}`;
  await page.locator('#ticket-new-form input').first().fill(uiSubject);
  await page.locator('#ticket-new-form select[aria-label="اولویت تیکت"]').selectOption('urgent');
  await page.locator('#ticket-new-form select[aria-label="بخش مقصد"]').selectOption('content');
  await page.locator('#ticket-new-form textarea').fill('متن تیکت آزمایشی از رابط کاربری برای بخش محتوا و روابط عمومی.');
  await page.locator('button[form="ticket-new-form"]').click();
  await page.waitForSelector('.pf-ticket-detail', { timeout: 12000 });
  await wait(600);
  const detailText = await page.locator('.pf-ticket-detail').innerText();
  check('new ticket opens detail with conversation history', detailText.includes(uiSubject) && detailText.includes('تاریخچه گفتگو') && detailText.includes('باز') && detailText.includes('متن تیکت آزمایشی از رابط کاربری'));
  await page.locator('.pf-ticket-reply textarea').fill('پیام تکمیلی فرستنده در تاریخچه گفتگو.');
  await page.locator('.pf-ticket-reply button[type="submit"]').click();
  await wait(1200);
  check('member reply appended to conversation', (await page.locator('.pf-ticket-messages').innerText()).includes('پیام تکمیلی فرستنده'));
  await page.screenshot({ path: 'qa/v116-ticket-detail.png' });

  // ---------- UI: admin tickets tab ----------
  await page.goto(`${BASE}/#/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-login-card');
  await page.locator('.pf-login-card input[type="email"]').fill('admin@nasab.local');
  await page.locator('.pf-login-card input[type="password"]').fill(seedPw('admin@nasab.local'));
  await page.locator('.pf-login-card button[type=submit]').click();
  await page.waitForSelector('.pf-admin', { timeout: 12000 });
  await page.goto(`${BASE}/#/admin/tickets`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-ticket-table tbody tr', { timeout: 12000 });
  check('admin tickets tab lists tickets in a table', (await page.locator('.pf-ticket-table tbody tr').count()) >= 6, `rows=${await page.locator('.pf-ticket-table tbody tr').count()}`);
  const row = page.locator('.pf-ticket-table tbody tr', { hasText: uiSubject }).first();
  await row.locator('button', { hasText: 'مشاهده و پاسخ' }).click();
  await page.waitForSelector('.pf-modal .pf-ticket-msg', { timeout: 10000 });
  await wait(500);
  check('admin ticket modal shows conversation history', (await page.locator('.pf-modal .pf-ticket-messages').innerText()).includes('متن تیکت آزمایشی از رابط کاربری'));
  await page.locator('.pf-modal .pf-ticket-reply textarea').fill('پاسخ مدیر به تیکت رابط کاربری.');
  await page.locator('.pf-modal .pf-ticket-reply button').click();
  await wait(1200);
  check('admin reply appears in ticket thread', (await page.locator('.pf-modal .pf-ticket-messages').innerText()).includes('پاسخ مدیر به تیکت رابط کاربری'));
  await page.locator('.pf-modal select[aria-label="تغییر وضعیت تیکت مدیریت"]').selectOption('closed');
  await wait(1200);
  check('admin changes ticket status to closed', (await page.locator('.pf-modal').innerText()).includes('بسته'));
  await page.screenshot({ path: 'qa/v116-admin-tickets.png' });
  await page.locator('.pf-modal .pf-icon-btn').first().click();
  await wait(400);
  await page.locator('.pf-admin-tickets .pf-tabs button', { hasText: 'پیام‌های فرم تماس' }).click();
  await wait(1000);
  const contactText = await page.locator('.pf-admin-tickets').innerText();
  check('admin contact messages tab shows About-form messages', contactText.includes('بیننده آزمون') && contactText.includes('موضوع آزمون فرم'));
} catch (err) {
  failed++;
  results.push('FAIL  unexpected — ' + (err && err.stack ? err.stack.split('\n').slice(0, 4).join(' | ') : err));
}
console.log(results.join('\n'));
console.log('\nERRORS: ' + (errors.length ? [...new Set(errors)].slice(0, 6).join('\n') : 'none'));
console.log(`\nSUMMARY: ${results.filter((r) => r.startsWith('PASS')).length} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
