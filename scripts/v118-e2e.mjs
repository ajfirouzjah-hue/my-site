// v1.18 end-to-end checks: custom roles (super-admin only), fully editable «درباره سازنده» page
// (in-page editor + admin tab), and configurable clan-galaxy camera angle (default 30°).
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
const post = (path, body, token) => fetch(`${BASE}${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nasab', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
const patch = (path, body, token) => fetch(`${BASE}${path}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nasab', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
const put = (path, body, token) => fetch(`${BASE}${path}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'nasab', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
const login = async (email) => (await (await post('/api/auth/login', { email, password: seedPw(email) })).json()).access_token;

let originalAbout = null;
let createdRoleKey = '';
try {
  // ---------- meta ----------
  const meta = await (await fetch(`${BASE}/api/meta`)).json();
  const mv = String(meta.version).split('.').map(Number);
  check('meta reports version 1.18+', mv[0] === 1 && mv[1] >= 18, meta.version);

  const adminTok = await login('admin@nasab.local', seedPw('admin@nasab.local'));
  const editorTok = await login('editor@nasab.local', seedPw('editor@nasab.local'));
  const clanAdminTok = await login('clanadmin@nasab.local', seedPw('clanadmin@nasab.local'));
  const memberTok = await login('member@nasab.local', seedPw('member@nasab.local'));

  // ---------- custom roles (super admin only) ----------
  let r = await post('/api/roles', { name: 'نقش بدون ورود', permissions: ['dashboard:read'] });
  check('creating a role requires login (401)', r.status === 401);
  r = await post('/api/roles', { name: 'نقش آزمایشی مدیر طایفه', permissions: ['dashboard:read'] }, clanAdminTok);
  check('clan admin cannot create roles (403)', r.status === 403);
  r = await post('/api/roles', { name: 'نقش آزمایشی عضو', permissions: ['dashboard:read'] }, memberTok);
  check('member cannot create roles (403)', r.status === 403);
  const roleName = `نقش آزمون ${Date.now().toString().slice(-5)}`;
  r = await post('/api/roles', { name: roleName, description: 'نقش سفارشی آزمایشی', permissions: ['dashboard:read', 'roles:read', 'roles:manage'] }, adminTok);
  const created = await r.json();
  createdRoleKey = created.role?.key || '';
  check('super admin creates a custom role with chosen permissions', r.status === 200 && /^custom_[a-z0-9_]+$/.test(createdRoleKey) && created.role.permissions.length === 3 && created.role.user_count === 0, createdRoleKey);
  let rolesList = await (await fetch(`${BASE}/api/roles`, { headers: { Authorization: 'Bearer ' + adminTok } })).json();
  const foundRole = rolesList.items.find((x) => x.key === createdRoleKey);
  check('new role appears in roles list with its permissions', Boolean(foundRole) && foundRole.permissions.sort().join(',') === 'dashboard:read,roles:manage,roles:read');
  r = await post('/api/roles', { name: roleName, permissions: [] }, adminTok);
  check('duplicate role name rejected (400)', r.status === 400);
  r = await post('/api/roles', { name: `نقش نامعتبر ${Date.now().toString().slice(-4)}`, permissions: ['not:a:perm'] }, adminTok);
  check('invalid permission key rejected (400)', r.status === 400);

  // give the custom role to the editor account: even with roles:manage they must NOT create roles
  r = await patch('/api/users/3', { role_key: createdRoleKey }, adminTok);
  check('admin assigns the custom role to a user', r.status === 200 && (await r.json()).user.roles.some((x) => x.key === createdRoleKey));
  const editorCustomTok = await login('editor@nasab.local', seedPw('editor@nasab.local'));
  r = await fetch(`${BASE}/api/roles`, { headers: { Authorization: 'Bearer ' + editorCustomTok } });
  check('user with roles:read can view roles', r.status === 200);
  r = await post('/api/roles', { name: 'نقش توسط غیر مدیر کل', permissions: ['dashboard:read'] }, editorCustomTok);
  check('non-super user with roles:manage still cannot create roles (403)', r.status === 403, `status=${r.status}`);
  r = await patch(`/api/roles/${createdRoleKey}/permissions`, { permissions: ['dashboard:read', 'roles:read', 'roles:manage', 'reports:read'] }, editorCustomTok);
  check('user with roles:manage can still edit permissions of existing roles', r.status === 200);
  // restore editor's original role
  r = await patch('/api/users/3', { role_key: 'editor', clan_id: 1 }, adminTok);
  check('editor role restored', r.status === 200);

  // ---------- about creator content (defaults + new editable section titles) ----------
  const about0 = (await (await fetch(`${BASE}/api/about`, { headers: { Authorization: `Bearer ${adminTok}` } })).json()).about;
  originalAbout = about0;
  check('about API exposes editable section titles + rights + site', about0.expertise_title === 'حوزه‌های تخصصی و علاقه‌مندی‌ها' && about0.timeline_title === 'سوابق شغلی و همکاری‌ها' && about0.rights.includes('تمامی حقوق') && about0.site_url === 'AminJabbary.ir');
  r = await put('/api/about', { about: { ...about0, expertise_title: 'تخصص‌های آزمایشی', timeline_title: 'سوابق آزمایشی' } }, adminTok);
  const editedAbout = (await r.json()).about;
  check('section titles are editable via API', r.status === 200 && editedAbout.expertise_title === 'تخصص‌های آزمایشی' && editedAbout.timeline_title === 'سوابق آزمایشی');
  await put('/api/about', { about: about0 }, adminTok);

  // ---------- UI ----------
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fa-IR' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 160)); });
  const waitP = (ms) => page.waitForTimeout(ms);

  // guest cannot edit about page
  await page.goto(`${BASE}/#/about`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-about-page', { timeout: 12000 });
  await waitP(600);
  check('guest sees no edit button on about-creator page', (await page.locator('button', { hasText: 'ویرایش این صفحه' }).count()) === 0 && (await page.locator('.pf-about-hero h1').innerText()).includes('امین جباری'));

  // admin login → roles page: create role button only for super admin
  await page.goto(`${BASE}/#/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-login-card');
  await page.locator('.pf-login-card input[type="email"]').fill('admin@nasab.local');
  await page.locator('.pf-login-card input[type="password"]').fill(seedPw('admin@nasab.local'));
  await page.locator('.pf-login-card button[type=submit]').click();
  await page.waitForSelector('.pf-admin', { timeout: 12000 });
  await page.goto(`${BASE}/#/admin/roles`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-roles .pf-role-card', { timeout: 12000 });
  await waitP(600);
  check('super admin sees «ساخت نقش جدید» button', (await page.locator('.pf-roles button', { hasText: 'ساخت نقش جدید' }).count()) === 1);
  const uiRoleName = `نقش رابط کاربری ${Date.now().toString().slice(-4)}`;
  await page.locator('.pf-roles button', { hasText: 'ساخت نقش جدید' }).click();
  await page.waitForSelector('#new-role-form');
  await page.locator('#new-role-form label:has-text("نام نقش") input').fill(uiRoleName);
  await page.locator('#new-role-form label:has-text("توضیح نقش") input').fill('نقش آزمایشی ساخته‌شده از پنل');
  const permChecks = page.locator('#new-role-form .pf-perm input[type=checkbox]');
  await permChecks.nth(0).check();
  await permChecks.nth(1).check();
  await page.locator('button[form="new-role-form"]').click();
  await waitP(1200);
  check('super admin creates a custom role from the UI', (await page.locator('.pf-role-card', { hasText: uiRoleName }).count()) === 1 && (await page.locator('.pf-roles').innerText()).includes('ساخته شد'));
  await page.screenshot({ path: 'qa/v118-roles.png', fullPage: false });

  // in-page editing of the about-creator page (admin)
  await page.goto(`${BASE}/#/about`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-about-page', { timeout: 12000 });
  await waitP(600);
  check('admin sees «ویرایش این صفحه» button', (await page.locator('button', { hasText: 'ویرایش این صفحه' }).count()) === 1);
  await page.locator('button', { hasText: 'ویرایش این صفحه' }).click();
  await page.waitForSelector('.pf-admin-about.is-inline', { timeout: 10000 });
  check('in-page editor opens with images + all content sections', (await page.locator('.pf-about-toolbar.is-editing').count()) === 1 && (await page.locator('.pf-admin-about.is-inline .pf-about-upload-box').count()) === 2 && (await page.locator('.pf-admin-about.is-inline .pf-about-row').count()) >= 6);
  const introTitleInput = page.locator('.pf-admin-about.is-inline label.pf-field', { hasText: 'عنوان بخش معرفی کامل' }).locator('input').first();
  await introTitleInput.fill('معرفی آزمایشی صفحه‌ی درباره سازنده');
  await page.locator('.pf-admin-about.is-inline button', { hasText: 'ذخیره‌ی تغییرات' }).first().click();
  await waitP(1400);
  const afterSave = await page.locator('.pf-about-page').innerText();
  check('saving inline editor returns to view with updated text', afterSave.includes('معرفی آزمایشی صفحه‌ی درباره سازنده') && (await page.locator('.pf-about-hero').count()) === 1);
  await page.screenshot({ path: 'qa/v118-about-inline.png', fullPage: false });
  await put('/api/about', { about: originalAbout }, adminTok);
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-about-page', { timeout: 12000 });
  await waitP(500);
  check('about content restored after test', (await page.locator('.pf-about-page').innerText()).includes('معرفی کامل'));

  // ---------- clan galaxy angle: default 30°, only galaxy theme, adjustable + persisted ----------
  const gctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fa-IR' });
  await gctx.addInitScript(() => {
    try { localStorage.setItem('nasab-family-v1', JSON.stringify({ state: { theme: 'galaxy', displayMode: 'asteroids', autoRotate: false }, version: 1 })); } catch { /* ignore */ }
  });
  const gp = await gctx.newPage();
  gp.on('pageerror', (e) => errors.push(e.message));
  gp.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 160)); });
  const ratio = async () => gp.locator('.card-slot').evaluateAll((els) => {
    const pts = els.filter((e) => e.style.visibility !== 'hidden' && !e.style.transform.includes('-9999')).map((e) => { const m = /translate3d\(([-\d.]+)px,\s*([-\d.]+)px/.exec(e.style.transform); return m ? [+m[1], +m[2]] : null; }).filter(Boolean);
    if (pts.length < 4) return 0;
    const xs = pts.map((v) => v[0]), ys = pts.map((v) => v[1]);
    return (Math.max(...ys) - Math.min(...ys)) / Math.max(1, Math.max(...xs) - Math.min(...xs));
  });
  const setRange = async (val) => {
    await gp.locator('.pf-camera-panel input[aria-label="زاویه دوربین"]').evaluate((el, v) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, String(v));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, val);
  };
  await gp.goto(`${BASE}/#/explorer`, { waitUntil: 'domcontentloaded' });
  await gp.waitForSelector('.asteroid-label:visible', { timeout: 25000 });
  await gp.waitForTimeout(3200);
  await gp.locator('.top-actions button', { hasText: 'تنظیم دوربین' }).click();
  await gp.waitForSelector('.pf-camera-panel', { timeout: 5000 });
  const panel0 = await gp.locator('.pf-camera-panel').innerText();
  const r30 = await ratio();
  check('clan galaxy defaults to the reference angle (30°) and the camera panel shows it', panel0.includes('زاویه دوربین') && panel0.includes('۳۰°') && panel0.includes('کهکشان طایفه') && r30 > 0.45 && r30 < 0.72, `ratio=${r30.toFixed(2)}`);
  await gp.screenshot({ path: 'qa/v118-clan-galaxy-angle.png', fullPage: false });

  // change angle to 20° → view flattens, panel updates
  await setRange(20);
  await gp.waitForTimeout(1500);
  const r20 = await ratio();
  check('angle slider changes the clan-galaxy view (20° flattens the ellipse)', (await gp.locator('.pf-camera-panel').innerText()).includes('۲۰°') && r20 < r30 - 0.1 && r20 > 0.25 && r20 < 0.52, `ratio30=${r30.toFixed(2)} ratio20=${r20.toFixed(2)}`);

  // tree theme does not use the galaxy angle panel and stays unchanged
  await gp.locator('.theme-btn', { hasText: 'درخت' }).click();
  await gp.waitForTimeout(1900);
  const treePanelText = await gp.locator('.pf-camera-panel').innerText();
  check('camera panel switches to the tree view (galaxy angle stays saved separately)', treePanelText.includes('درخت شاخه‌وبرگ') && treePanelText.includes('۳°') && (await gp.locator('.app').getAttribute('data-theme')) === 'tree-vertical', treePanelText.replace(/\n/g, ' ').slice(0, 80));
  // rotate galaxy view by dragging, then switch away and back → returns to the configured angle
  await gp.locator('.theme-btn', { hasText: 'کهکشان' }).click();
  await gp.waitForTimeout(2300);
  const rBack = await ratio();
  check('returning to the galaxy restores the configured 20° angle', (await gp.locator('.pf-camera-panel').innerText()).includes('۲۰°') && Math.abs(rBack - r20) < 0.05, `ratio=${rBack.toFixed(2)} (20°=${r20.toFixed(2)})`);
  await gp.mouse.move(420, 260); await gp.mouse.down(); await gp.mouse.move(430, 420, { steps: 10 }); await gp.mouse.up();
  await gp.waitForTimeout(800);
  const rRot = await ratio();
  await gp.locator('.theme-btn', { hasText: 'درخت' }).click();
  await gp.waitForTimeout(1700);
  await gp.locator('.theme-btn', { hasText: 'کهکشان' }).click();
  await gp.waitForTimeout(2300);
  const rReset = await ratio();
  check('galaxy is navigable and re-entering resets it to the configured angle', Math.abs(rRot - r20) > 0.05 && Math.abs(rReset - r20) < 0.05, `rot=${rRot.toFixed(2)} reset=${rReset.toFixed(2)} (20°=${r20.toFixed(2)})`);

  // reset to default (30°) and persistence after reload
  await gp.locator('.pf-camera-panel button', { hasText: 'بازنشانی' }).click();
  await gp.waitForTimeout(1600);
  const rDef = await ratio();
  await gp.reload({ waitUntil: 'domcontentloaded' });
  await gp.waitForSelector('.asteroid-label:visible', { timeout: 20000 });
  await gp.waitForTimeout(3000);
  await gp.locator('.top-actions button', { hasText: 'تنظیم دوربین' }).click();
  await gp.waitForSelector('.pf-camera-panel', { timeout: 5000 });
  const rReload = await ratio();
  check('reset button + persistence: reload keeps galaxy theme at 30°', (await gp.locator('.pf-camera-panel').innerText()).includes('۳۰°') && Math.abs(rDef - r30) < 0.05 && Math.abs(rReload - r30) < 0.05, `def=${rDef.toFixed(2)} reload=${rReload.toFixed(2)} (30°=${r30.toFixed(2)})`);
  await gctx.close();
  await ctx.close();
  if (originalAbout) { await put('/api/about', { about: originalAbout }, adminTok); }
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
