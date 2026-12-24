// v1.17 end-to-end checks: «درباره سازنده» editable content + image uploads + rights/site URL,
// dashboard demographics, active-users pages, and always-navigable clan galaxy.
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
const check = (n, c, e = '') => { results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${e ? ' — ' + e : ''}`); if (!c) failed++; };
const errors = [];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const post = (path, body, token) => fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nasab', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
const put = (path, body, token) => fetch(`${BASE}${path}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nasab', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
const login = async (email) => (await (await post('/api/auth/login', { email, password: seedPw(email) })).json()).access_token;
const PNG_1X1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII=';

let originalAbout = null;
try {
  // ---------- API: meta, about content, uploads, demographics, active users ----------
  const meta = await (await fetch(`${BASE}/api/meta`)).json();
  const mv = String(meta.version).split('.').map(Number);
  check('meta reports version 1.17+', mv[0] === 1 && mv[1] >= 17, meta.version);

  const _admTok = await login('admin@nasab.local', seedPw('admin@nasab.local'));
  const about0 = (await (await fetch(`${BASE}/api/about`, { headers: { Authorization: `Bearer ${_admTok}` } })).json()).about;
  originalAbout = about0;
  check('about API returns default creator content with rights + site', about0.name === 'امین جباری فیروزجاه' && about0.rights.includes('تمامی حقوق برای امین جباری فیروزجاه محفوظ است') && about0.site_url === 'AminJabbary.ir' && about0.phones.length === 2);

  const adminTok = _admTok;
  const memberTok = await login('member@nasab.local', seedPw('member@nasab.local'));
  let r = await put('/api/about', { about: { ...about0, name: 'تغییر غیرمجاز' } });
  check('updating about page requires login (401)', r.status === 401);
  r = await put('/api/about', { about: { ...about0, name: 'تغییر غیرمجاز' } }, memberTok);
  check('member cannot edit about page (403)', r.status === 403);

  // uploads
  r = await post('/api/uploads', { data_url: `data:image/png;base64,${PNG_1X1}` });
  check('uploading an image requires login (401)', r.status === 401);
  r = await post('/api/uploads', { data_url: 'data:text/plain;base64,aGVsbG8=' }, adminTok);
  check('non-image upload rejected (400)', r.status === 400);
  r = await post('/api/uploads', { data_url: `data:image/png;base64,${PNG_1X1}` }, adminTok);
  const up = await r.json();
  check('admin uploads logo/image file', r.status === 200 && /^\/api\/uploads\/up-[a-z0-9-]+\.png$/.test(up.url || ''), up.url);
  const fileRes = await fetch(`${BASE}${up.url}`);
  check('uploaded image is served publicly with image/png', fileRes.status === 200 && (fileRes.headers.get('content-type') || '').startsWith('image/png'));

  // edit content + images via API
  const edited = {
    ...about0,
    name: 'امین جباری فیروزجاه',
    lead: 'متن آزمایشی ویرایش‌شده از پنل مدیریت برای صفحه درباره سازنده.',
    platform_text: 'متن آزمایشی معرفی پلتفرم که از پنل مدیریت ویرایش شده است.',
    logo_url: up.url,
    image_url: up.url,
    phones: ['09116403900', '09034064377', '02100000000'],
  };
  r = await put('/api/about', { about: edited }, adminTok);
  const savedAbout = (await r.json()).about;
  check('admin edits about texts, phones and images', r.status === 200 && savedAbout.lead.includes('متن آزمایشی ویرایش‌شده') && savedAbout.logo_url === up.url && savedAbout.image_url === up.url && savedAbout.phones.length === 3);
  const about1 = (await (await fetch(`${BASE}/api/about`, { headers: { Authorization: `Bearer ${adminTok}` } })).json()).about;
  check('public about API reflects saved changes', about1.platform_text.includes('از پنل مدیریت ویرایش شده') && about1.logo_url === up.url);

  // dashboard demographics
  r = await fetch(`${BASE}/api/reports/overview`, { headers: { Authorization: 'Bearer ' + adminTok } });
  const ov = await r.json();
  const d = ov.demographics;
  const groupSum = d ? d.age_groups.reduce((s, g) => s + g.count, 0) : -1;
  check('overview returns demographics: average age, gender split, age groups', r.status === 200 && d && typeof d.average_age === 'number' && d.average_age > 0 && d.with_age > 100 && d.gender.male > 0 && d.gender.female > 0 && d.age_groups.length === 5 && groupSum === d.with_age && d.gender.male + d.gender.female === d.with_age, d ? `avg=${d.average_age} with=${d.with_age} m=${d.gender.male} f=${d.gender.female} sum=${groupSum}` : 'no demographics');

  // active users
  const au = await (await fetch(`${BASE}/api/active-users`)).json();
  check('active-users API: most active, logged-in count, managed clans', au.stats.total_users === 5 && au.stats.logged_in_count === 5 && au.stats.managed_clans_count >= 4 && au.most_active && au.most_active.actions === Math.max(...au.users.map((u) => u.actions)) && au.users.length === 5, JSON.stringify(au.stats));
  check('active-users API lists clans with managers and their managers', au.managed_clans.length >= 4 && au.managed_clans.every((c) => c.managers.length > 0) && au.managed_clans.some((c) => c.name.includes('ادبی')));
  const prof = await (await fetch(`${BASE}/api/active-users/${au.most_active.id}`)).json();
  check('active-user profile API exposes contact ways and recent activity', prof.user && prof.user.email && prof.user.phone && prof.user.roles.length >= 1 && Array.isArray(prof.recent_actions) && prof.recent_actions.length > 0);
  r = await fetch(`${BASE}/api/active-users/99999`);
  check('unknown active-user profile returns 404', r.status === 404);

  // ---------- UI ----------
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fa-IR' });
  await ctx.addInitScript(() => {
    try {
      if (!localStorage.getItem('nasab-family-v1')) localStorage.setItem('nasab-family-v1', JSON.stringify({ state: { theme: 'galaxy', displayMode: 'asteroids', autoRotate: false }, version: 1 }));
    } catch { /* ignore */ }
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 160)); });
  const waitP = (ms) => page.waitForTimeout(ms);

  await page.goto(`${BASE}/#/`, { waitUntil: 'domcontentloaded' });
  await waitP(1200);
  const navLinks = await page.locator('.pf-nav-links a').allInnerTexts();
  check('nav renamed to «درباره سازنده» and adds «کاربران فعال»', navLinks.some((t) => t.includes('درباره سازنده')) && navLinks.some((t) => t.includes('کاربران فعال')) && !navLinks.some((t) => t.trim() === 'درباره ما'), navLinks.join(' | '));
  const heroRights = await page.locator('.pf-hero-rights').innerText();
  check('home platform intro shows rights line + AminJabbary.ir', heroRights.includes('تمامی حقوق برای امین جباری فیروزجاه محفوظ است') && (await page.locator('.pf-hero-rights a[href*="AminJabbary.ir"]').count()) === 1, heroRights.replace(/\n/g, ' '));
  const footerText = await page.locator('.pf-footer').innerText();
  check('footer shows rights line + AminJabbary.ir', footerText.includes('تمامی حقوق برای امین جباری فیروزجاه محفوظ است') && (await page.locator('.pf-footer a[href*="AminJabbary.ir"]').count()) === 1);

  // about creator page reflects saved edits + uploaded images
  await page.goto(`${BASE}/#/about`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-about-page', { timeout: 12000 });
  await waitP(800);
  const aboutText = await page.locator('.pf-about-page').innerText();
  check('about-creator page shows edited texts', aboutText.includes('متن آزمایشی ویرایش‌شده از پنل مدیریت') && aboutText.includes('از پنل مدیریت ویرایش شده') && aboutText.includes('درباره سازنده'));
  check('about-creator page shows uploaded logo + personal image', (await page.locator('.pf-about-logo').count()) === 1 && (await page.locator('.pf-about-photo').count()) === 1 && (await page.locator('.pf-about-photo').getAttribute('src') || '').includes('/api/uploads/'));
  check('about-creator page shows rights line + site address (hero + platform section)', aboutText.includes('تمامی حقوق برای امین جباری فیروزجاه محفوظ است') && aboutText.includes('AminJabbary.ir') && (await page.locator('.pf-about-page a[href*="AminJabbary.ir"]').count()) >= 2 && aboutText.includes('معرفی پلتفرم'));
  await page.screenshot({ path: 'qa/v117-about-creator.png', fullPage: false });

  // active users page + profile page
  await page.goto(`${BASE}/#/active-users`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-active-page', { timeout: 12000 });
  await waitP(600);
  const auText = await page.locator('.pf-active-page').innerText();
  check('active-users page shows most active, logged-in members and managed clans', auText.includes('فعال‌ترین کاربر') && auText.includes(au.most_active.name) && auText.includes('اعضای واردشده') && auText.includes('طایفه‌های دارای مدیر') && auText.includes('طایفه‌ی ادبی') && (await page.locator('.pf-active-user-card').count()) === 5);
  await page.screenshot({ path: 'qa/v117-active-users.png', fullPage: false });
  await page.locator('.pf-active-user-main').first().click();
  await page.waitForSelector('.pf-user-profile', { timeout: 12000 });
  await waitP(600);
  const profText = await page.locator('.pf-user-profile').innerText();
  check('active user profile page shows contact ways + recent activity', profText.includes('راه‌های ارتباطی') && profText.includes('@nasab.local') && profText.includes('09110000000') && profText.includes('فعالیت‌های اخیر'), profText.slice(0, 80).replace(/\n/g, ' '));
  await page.screenshot({ path: 'qa/v117-user-profile.png', fullPage: false });

  // admin login → dashboard demographics + about editor
  await page.goto(`${BASE}/#/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-login-card');
  await page.locator('.pf-login-card input[type="email"]').fill('admin@nasab.local');
  await page.locator('.pf-login-card input[type="password"]').fill(seedPw('admin@nasab.local'));
  await page.locator('.pf-login-card button[type=submit]').click();
  await page.waitForSelector('.pf-admin', { timeout: 12000 });
  await waitP(1500);
  const dashText = await page.locator('.pf-dash').innerText();
  check('admin dashboard shows average age, gender distribution and age groups', dashText.includes('میانگین سن') && dashText.includes('توزیع جنسیت') && dashText.includes('آقایان') && dashText.includes('بانوان') && dashText.includes('رده‌های سنی') && dashText.includes('جوان (۱۸ تا ۲۹ سال)') && (await page.locator('.pf-demo-fill').count()) >= 7);
  await page.screenshot({ path: 'qa/v117-dashboard-demographics.png', fullPage: false });

  await page.goto(`${BASE}/#/admin/about`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-admin-about', { timeout: 12000 });
  await waitP(1000);
  check('admin about tab renders editor with images + content fields', (await page.locator('.pf-admin-about').count()) === 1 && (await page.locator('.pf-about-upload-box').count()) === 2 && (await page.locator('.pf-admin-about input[type=file]').count()) === 2 && (await page.locator('.pf-admin-about .pf-about-row').count()) >= 6);
  // edit the name through the UI and save, then verify on the public page
  const nameInput = page.locator('.pf-admin-about label.pf-field', { hasText: 'نام سازنده' }).locator('input').first();
  await nameInput.fill('امین جباری فیروزجاه — ویرایش پنل');
  await page.locator('.pf-admin-about button', { hasText: 'ذخیره‌ی تغییرات' }).first().click();
  await waitP(1200);
  check('admin saves about content from the panel', (await page.locator('.pf-admin-about').innerText()).includes('ذخیره شد'));
  await page.goto(`${BASE}/#/about`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-about-page', { timeout: 12000 });
  await waitP(700);
  check('saved admin edit appears on the about-creator page', (await page.locator('.pf-about-hero h1').innerText()).includes('ویرایش پنل'));
  await page.screenshot({ path: 'qa/v117-admin-about.png', fullPage: false });

  // clan galaxy: rotate works initially and after switching to tree and back
  const pts = async () => page.locator('.card-slot').evaluateAll((els) => els.filter((e) => e.style.visibility !== 'hidden' && !e.style.transform.includes('-9999')).slice(0, 8).map((e) => { const m = /translate3d\(([-\d.]+)px,\s*([-\d.]+)px/.exec(e.style.transform); return m ? [Math.round(+m[1]), Math.round(+m[2])] : [0, 0]; }));
  const dragKind = async () => {
    const a = await pts();
    await page.mouse.move(420, 260); await page.mouse.down(); await page.mouse.move(560, 300, { steps: 8 }); await page.mouse.up();
    await waitP(700);
    const c = await pts();
    const disp = a.map((v, i) => (c[i] ? [c[i][0] - v[0], c[i][1] - v[1]] : null)).filter(Boolean);
    if (!disp.length) return 'NONE';
    const meanX = disp.reduce((s, dd) => s + dd[0], 0) / disp.length, meanY = disp.reduce((s, dd) => s + dd[1], 0) / disp.length;
    const spread = Math.max(...disp.map((dd) => Math.hypot(dd[0] - meanX, dd[1] - meanY)));
    return spread > 25 ? 'ROTATE' : (Math.hypot(meanX, meanY) > 15 ? 'PAN' : 'NO-OP');
  };
  await page.goto(`${BASE}/#/explorer`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.asteroid-label:visible', { timeout: 20000 });
  await waitP(2600);
  const g0 = await dragKind();
  await page.locator('.theme-btn', { hasText: 'درخت' }).click();
  await waitP(1900);
  const gTree = await dragKind();
  await page.locator('.theme-btn', { hasText: 'کهکشان' }).click();
  await waitP(2500);
  const g1 = await dragKind();
  await page.locator('.theme-btn', { hasText: 'درخت' }).click();
  await waitP(1800);
  await page.locator('.theme-btn', { hasText: 'کهکشان' }).click();
  await waitP(2500);
  const g2 = await dragKind();
  check('clan galaxy rotates on first load, stays pannable in tree, and still rotates after tree → galaxy (twice)', g0 === 'ROTATE' && gTree === 'PAN' && g1 === 'ROTATE' && g2 === 'ROTATE', `${g0} / ${gTree} / ${g1} / ${g2}`);
  // zoom still works in galaxy
  const beforeZoom = await pts();
  await page.mouse.move(700, 500); await page.mouse.wheel(0, -420); await waitP(900);
  const afterZoom = await pts();
  check('clan galaxy zoom works after switching back', JSON.stringify(beforeZoom) !== JSON.stringify(afterZoom));
  await page.screenshot({ path: 'qa/v117-clan-galaxy.png', fullPage: false });

  // restore original about content (keep the page clean for other suites)
  if (originalAbout) {
    await put('/api/about', { about: originalAbout }, adminTok);
    const restored = (await (await fetch(`${BASE}/api/about`)).json()).about;
    check('about content restored to defaults', restored.name === originalAbout.name && restored.logo_url === '');
  }
  await ctx.close();
} catch (err) {
  failed++;
  results.push('FAIL  unexpected — ' + (err && err.stack ? err.stack.split('\n').slice(0, 4).join(' | ') : err));
  if (originalAbout) { try { const t = await login('admin@nasab.local', seedPw('admin@nasab.local')); await put('/api/about', { about: originalAbout }, t); } catch { /* ignore */ } }
}
console.log(results.join('\n'));
console.log('\nERRORS: ' + (errors.length ? [...new Set(errors)].slice(0, 6).join('\n') : 'none'));
console.log(`\nSUMMARY: ${results.filter((r) => r.startsWith('PASS')).length} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
