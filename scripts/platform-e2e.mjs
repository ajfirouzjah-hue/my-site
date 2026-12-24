// Full-stack UI tests for the Bandpey platform (requires the local server on :8787).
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
const results = [];
let failed = 0;
const check = (name, cond, extra = '') => {
  results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
  if (!cond) failed += 1;
};
const wait = (ms) => page.waitForTimeout(ms);

const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fa-IR', acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 180));
});

async function loginAs(label) {
  const email = { 'مدیر کل': 'admin@nasab.local', 'مدیر طایفه': 'clanadmin@nasab.local', 'ویرایشگر': 'editor@nasab.local', 'تأییدکننده': 'verifier@nasab.local', 'عضو': 'member@nasab.local' }[label] || 'admin@nasab.local';
  await page.goto(`${BASE}/#/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-login-card');
  await page.locator('.pf-login-card input[type="email"]').fill(email);
  await page.locator('.pf-login-card input[type="password"]').fill(seedPw(email));
  await page.locator('.pf-login-card button[type=submit]').click();
  await wait(900);
}

async function logout() {
  const btn = page.locator('.pf-admin-side-link.danger');
  if (await btn.count()) {
    await btn.click();
    await wait(700);
  }
}

try {
  /* ------------------------------ public ------------------------------ */
  await page.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-hero', { timeout: 15000 });
  await wait(1500);
  check('home hero renders', (await page.locator('.pf-hero h1').innerText()).includes('پلتفرم زنده'));
  const stats = (await page.locator('.pf-stats').innerText()).replace(/\n/g, ' ');
  const metaForStats = await (await fetch(`${BASE}/api/meta`)).json();
  const faCount = String(metaForStats.stats.clans).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
  check('home shows clan count & capacity', stats.includes(faCount) && stats.includes('۵۰۰ هزار'), stats.slice(0, 80));
  await page.screenshot({ path: 'qa/pf-home.png' });

  // global search
  await wait(800);
  await page.locator('.pf-hero-search input').fill('بابایی');
  await page.waitForSelector('.pf-search-item', { timeout: 8000 });
  check('home search finds clan', (await page.locator('.pf-search-drop').innerText()).includes('طایفه‌ی بابایی'));
  await page.locator('.pf-search-item').first().click();
  await page.waitForSelector('.asteroid-label', { timeout: 20000 });
  await wait(3800);
  check('clan explorer opens from search', page.url().includes('#/clan/2'), page.url());
  check('clan explorer defaults to asteroid mode', (await page.locator('.asteroid-label').count()) > 5 && (await page.locator('.person-card').count()) === 0, `labels=${await page.locator('.asteroid-label').count()}`);
  check('clan context in topbar', (await page.locator('.brand-sub').innerText()).includes('طایفه‌ی بابایی'));
  const firstLabel = page.locator('.asteroid-label').first();
  await firstLabel.hover({ force: true });
  await wait(1000);
  const tipOpacity = Number(await firstLabel.locator('.asteroid-tip').evaluate((el) => getComputedStyle(el).opacity));
  check('asteroid hover shows details popover', tipOpacity > 0.9, `opacity=${tipOpacity}`);
  await page.screenshot({ path: 'qa/pf-clan-asteroids.png' });
  await page.locator('.mode-toggle button', { hasText: 'کارت‌ها' }).click();
  await wait(700);
  check('toggle switches clan explorer to cards', (await page.locator('.person-card').count()) > 5 && (await page.locator('.asteroid-label').count()) === 0);
  await page.locator('.back-btn').click();
  await page.waitForSelector('.pf-clan-card', { timeout: 10000 });
  await wait(600);
  check('back button returns to clan directory', page.url().includes('#/clans'));

  // directory filters
  check('clan directory lists 24 per page', (await page.locator('.pf-clan-card').count()) === 24, `n=${await page.locator('.pf-clan-card').count()}`);
  check('east/west region tabs removed', (await page.locator('.pf-tabs').count()) === 0);
  await page.locator('select[aria-label="مرتب‌سازی بر اساس اندازه‌ی طایفه"]').selectOption('smallest');
  await wait(700);
  const smallestCards = await page.locator('.pf-clan-card').allInnerTexts();
  check('tribe size sort works', smallestCards.length > 0 && !smallestCards[0].includes('ادبی'));
  await page.locator('select[aria-label="مرتب‌سازی بر اساس اندازه‌ی طایفه"]').selectOption('largest');
  await wait(500);
  await page.locator('.pf-toolbar .pf-search-box input').fill('بابایی');
  await page.locator('.pf-toolbar .pf-search-box .pf-btn').click();
  await wait(700);
  check('directory search narrows to one clan', (await page.locator('.pf-clan-card').count()) === 1);
  await page.locator('.pf-clan-card').first().click();
  await page.waitForSelector('.card-slot', { timeout: 20000 });
  await wait(2600);
  check('clan card opens 3D explorer', page.url().includes('#/clan/2') && (await page.locator('.asteroid-label, .person-card').count()) > 5, `url=${page.url()}`);
  await page.goto(`${BASE}/#/pages/about-bandpey`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-article');
  check('CMS page renders', (await page.locator('.pf-article h1').innerText()).includes('درباره‌ی طوایف بندپی'));

  /* ---------------------------- admin: super --------------------------- */
  await loginAs('مدیر کل');
  await page.waitForSelector('.pf-admin', { timeout: 12000 });
  await wait(1000);
  check('super admin lands on dashboard', page.url().includes('#/admin'), page.url());
  check('dashboard shows stat cards', (await page.locator('.pf-stat-card').count()) === 7, `n=${await page.locator('.pf-stat-card').count()}`);
  check('admin nav has all 14 tabs', (await page.locator('.pf-admin-nav-btn').count()) === 14 && (await page.locator('.pf-admin-nav-btn').allInnerTexts()).some((t) => t.includes('تیکت')) && (await page.locator('.pf-admin-nav-btn').allInnerTexts()).some((t) => t.includes('درباره سازنده')), `n=${await page.locator('.pf-admin-nav-btn').count()}`);
  await page.screenshot({ path: 'qa/pf-admin-dashboard.png' });

  // clans tab
  await page.locator('.pf-admin-nav-btn', { hasText: 'طوایف' }).click();
  await page.waitForSelector('.pf-table tbody tr', { timeout: 10000 });
  await wait(500);
  check('clans tab lists 15 rows per page', (await page.locator('.pf-table tbody tr').count()) === 15);
  check('super admin sees new-clan button', (await page.locator('.pf-toolbar .pf-btn.gold', { hasText: 'طایفه‌ی جدید' }).count()) === 1);
  await page.screenshot({ path: 'qa/pf-admin-clans.png' });

  // members tab: PII + add + archive
  await page.getByRole('button', { name: 'اعضا', exact: true }).click();
  await page.waitForSelector('.pf-table tbody tr', { timeout: 10000 });
  await wait(700);
  const memberText = await page.locator('.pf-table').innerText();
  check('members tab shows unmasked phones for super admin', /09\d{9}/.test(memberText), memberText.match(/09\d{9}/)?.[0] || 'none');
  await page.locator('.pf-toolbar .pf-btn.gold', { hasText: 'افزودن عضو' }).click();
  await page.waitForSelector('#member-form');
  const inputs = page.locator('#member-form input');
  await inputs.nth(0).fill('آزمون');
  await inputs.nth(1).fill('رابط');
  await inputs.nth(2).fill('3');
  await inputs.nth(3).fill('1992-03-04');
  await inputs.nth(5).fill('مهندس تست');
  await inputs.nth(6).fill('لاله‌بند');
  await inputs.nth(7).fill('09121112233');
  await page.screenshot({ path: 'qa/pf-admin-member-form.png' });
  await page.locator('button[form="member-form"]').click();
  await wait(1300);
  await page.locator('.pf-toolbar .pf-search-box input').fill('رابط');
  await page.locator('.pf-toolbar .pf-search-box .pf-btn').click();
  await wait(900);
  check('member added through admin UI', (await page.locator('.pf-table tbody').innerText()).includes('آزمون رابط'));
  check('new member phone stored & shown to admin', (await page.locator('.pf-table tbody').innerText()).includes('09121112233'));
  page.once('dialog', (d) => d.accept());
  await page.locator('.pf-table tbody tr').first().locator('button[title="بایگانی"]').click();
  await wait(1000);
  check('member archived through admin UI', !(await page.locator('.pf-table tbody').innerText()).includes('آزمون رابط'));
  await page.locator('.pf-toolbar .pf-search-box input').fill('');
  await page.locator('.pf-toolbar .pf-search-box .pf-btn').click();
  await wait(600);

  // users tab
  await page.locator('.pf-admin-nav-btn', { hasText: 'کاربران' }).click();
  await page.waitForSelector('.pf-table tbody tr', { timeout: 10000 });
  await wait(500);
  check('users tab lists 5 users', (await page.locator('.pf-table tbody tr').count()) === 5, `n=${await page.locator('.pf-table tbody tr').count()}`);
  check('users table shows roles', (await page.locator('.pf-table').innerText()).includes('مدیر کل'));
  await page.screenshot({ path: 'qa/pf-admin-users.png' });

  // roles tab
  await page.locator('.pf-admin-nav-btn', { hasText: 'نقش‌ها و دسترسی‌ها' }).click();
  await page.waitForSelector('.pf-role-card', { timeout: 10000 });
  await wait(500);
  check('roles tab shows built-in roles (>= 5)', (await page.locator('.pf-role-card').count()) >= 5);
  const superCard = page.locator('.pf-role-card', { hasText: 'super_admin' });
  check('super admin role is locked', (await superCard.locator('input:disabled').count()) > 15);
  await page.screenshot({ path: 'qa/pf-admin-roles.png' });

  // content tab
  await page.locator('.pf-admin-nav-btn', { hasText: 'مدیریت محتوا' }).click();
  await page.waitForSelector('.pf-table tbody tr', { timeout: 10000 });
  await wait(400);
  check('content tab lists pages', (await page.locator('.pf-table tbody tr').count()) >= 4);

  // notifications tab: send
  await page.locator('.pf-admin-nav-btn', { hasText: 'اطلاع‌رسانی' }).click();
  await page.waitForSelector('.pf-compose', { timeout: 10000 });
  await wait(500);
  const before = await page.locator('.pf-notif-item').count();
  await page.locator('.pf-compose input').first().fill('اطلاعیه‌ی آزمایشی رابط کاربری');
  await page.locator('.pf-compose textarea').fill('این اطلاعیه از پنل مدیریت برای بررسی ارسال شد.');
  await page.locator('.pf-compose button[type=submit]').click();
  await wait(1100);
  check('notification sent from UI', (await page.locator('.pf-notif-list').innerText()).includes('اطلاعیه‌ی آزمایشی رابط کاربری') && (await page.locator('.pf-notif-item').count()) === before + 1);
  await page.screenshot({ path: 'qa/pf-admin-notifications.png' });

  // reports tab + CSV download
  await page.locator('.pf-admin-nav-btn', { hasText: 'گزارش‌ها' }).click();
  await page.waitForSelector('.pf-stat-grid', { timeout: 10000 });
  await wait(600);
  check('reports tab shows 4 summary cards', (await page.locator('.pf-tab .pf-stat-card').count()) === 4);
  const [dlCsv] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.locator('.pf-tab .pf-btn.gold', { hasText: 'خروجی CSV' }).click()]);
  check('CSV report downloads', dlCsv.suggestedFilename() === 'nasab-members.csv', dlCsv.suggestedFilename());
  await page.screenshot({ path: 'qa/pf-admin-reports.png' });

  // backups tab: create, verify, download
  await page.locator('.pf-admin-nav-btn', { hasText: 'پشتیبان‌گیری' }).click();
  await page.waitForSelector('.pf-inline-form', { timeout: 10000 });
  await wait(500);
  const rowsBefore = await page.locator('.pf-table tbody tr').count();
  await page.locator('.pf-inline-form input').fill('پشتیبان آزمایشی UI');
  await page.locator('.pf-inline-form .pf-btn.gold').click();
  await wait(1500);
  const rowsAfter = await page.locator('.pf-table tbody tr').count();
  check('backup created from UI', rowsAfter === rowsBefore + 1, `${rowsBefore}→${rowsAfter}`);
  await page.locator('.pf-table tbody tr').first().locator('button[title="بررسی سلامت (checksum)"]').click();
  await wait(800);
  check('backup checksum verified from UI', (await page.locator('.pf-tab').innerText()).includes('تأیید شد'));
  const [dlBackup] = await Promise.all([page.waitForEvent('download', { timeout: 10000 }), page.locator('.pf-table tbody tr').first().locator('button[title="دانلود پشتیبان"]').click()]);
  check('backup file downloads', dlBackup.suggestedFilename().endsWith('.db'), dlBackup.suggestedFilename());
  await page.screenshot({ path: 'qa/pf-admin-backups.png' });

  // audit tab
  await page.locator('.pf-admin-nav-btn', { hasText: 'لاگ ممیزی' }).click();
  await page.waitForSelector('.pf-table tbody tr', { timeout: 10000 });
  await wait(500);
  const auditText = await page.locator('.pf-table').innerText();
  check('audit log shows Persian actions', auditText.includes('ورود موفق') && auditText.includes('ایجاد پشتیبان'));
  await page.screenshot({ path: 'qa/pf-admin-audit.png' });

  /* --------------------------- admin: clan admin ----------------------- */
  await logout();
  await loginAs('مدیر طایفه');
  await page.waitForSelector('.pf-admin', { timeout: 12000 });
  await wait(900);
  const clanAdminTabs = await page.locator('.pf-admin-nav-btn').allInnerTexts();
  check('clan admin has no roles/backups tabs', !clanAdminTabs.some((t) => t.includes('نقش‌ها')) && !clanAdminTabs.some((t) => t.includes('پشتیبان‌گیری')), clanAdminTabs.join(' / '));
  await page.getByRole('button', { name: 'اعضا', exact: true }).click();
  await page.waitForSelector('.pf-table tbody tr', { timeout: 10000 });
  await wait(600);
  check('clan admin member selector scoped to one clan', (await page.locator('.pf-toolbar .pf-select.wide option').count()) === 1);
  await page.locator('.pf-admin-nav-btn', { hasText: 'کاربران' }).click();
  await page.waitForSelector('.pf-table tbody tr', { timeout: 10000 });
  await wait(500);
  check('clan admin users tab is view-only', (await page.locator('.pf-tab .pf-note').innerText()).includes('فقط امکان مشاهده'));
  await page.screenshot({ path: 'qa/pf-admin-clanadmin.png' });

  /* ----------------------------- member role --------------------------- */
  await logout();
  await loginAs('عضو');
  await wait(700);
  check('member lands on public home', !page.url().includes('#/admin'), page.url());
  await page.goto(`${BASE}/#/admin`, { waitUntil: 'domcontentloaded' });
  await wait(1200);
  check('member sees access denied in admin', (await page.locator('.pf-denied').count()) === 1 && (await page.locator('.pf-denied').innerText()).includes('دسترسی مدیریتی ندارید'));

  /* -------------------------------- mobile ----------------------------- */
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fa-IR' });
  const m = await mctx.newPage();
  await m.goto(`${BASE}/`, { waitUntil: 'domcontentloaded' });
  await m.waitForSelector('.pf-hero');
  await m.waitForTimeout(1400);
  const overflowHome = await m.evaluate(() => document.querySelector('.pf-app').scrollWidth - document.querySelector('.pf-app').clientWidth);
  check('mobile home has no horizontal overflow', overflowHome <= 2, `overflow=${overflowHome}px`);
  await m.screenshot({ path: 'qa/pf-mobile-home.png' });
  await m.goto(`${BASE}/#/clans`, { waitUntil: 'domcontentloaded' });
  await m.waitForSelector('.pf-clan-card');
  await m.waitForTimeout(900);
  check('mobile clan directory renders cards', (await m.locator('.pf-clan-card').count()) > 3);
  await m.screenshot({ path: 'qa/pf-mobile-clans.png' });
  await mctx.close();
} catch (err) {
  failed += 1;
  results.push('FAIL  unexpected error — ' + (err && err.stack ? err.stack.split('\n').slice(0, 4).join(' | ') : err));
}

console.log(results.join('\n'));
console.log('\nERRORS: ' + (errors.length ? '\n' + [...new Set(errors)].slice(0, 8).join('\n') : 'none'));
console.log(`\nSUMMARY: ${results.filter((r) => r.startsWith('PASS')).length} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
