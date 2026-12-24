import { chromium } from 'playwright-core';
import fs from 'node:fs';
import { seedPw } from './_creds.mjs';
const BASE = process.env.PLATFORM_URL || 'http://127.0.0.1:8787';
fs.mkdirSync('qa', { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fa-IR' })).newPage();
const results = []; let failed = 0;
const check = (n, c, e = '') => { results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${e ? ' — ' + e : ''}`); if (!c) failed++; };
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 150)); });
const wait = (ms) => page.waitForTimeout(ms);
try {
  // API: create clan with parent + ethnicity, then detach parent
  const ld = await (await fetch(`${BASE}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'admin@nasab.local', password: seedPw('admin@nasab.local') }) })).json();
  const H = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + ld.access_token };
  const cname = 'طایفه‌ی آزمون ' + Date.now().toString().slice(-4);
  const cr = await (await fetch(`${BASE}/api/clans`, { method: 'POST', headers: H, body: JSON.stringify({ name: cname, surname: 'آزمون', village: 'افرابن', region: 'east', description: 'تست', parent_clan_id: 121, ethnicity_id: 1 }) })).json();
  check('create clan with parent & ethnicity', Boolean(cr.clan?.id) && cr.clan.parent_clan_id === 121 && cr.clan.ethnicity_id === 1, JSON.stringify(cr.clan?.parent_clan_id));
  const pt = await (await fetch(`${BASE}/api/clans/${cr.clan.id}`, { method: 'PATCH', headers: H, body: JSON.stringify({ parent_clan_id: null }) })).json();
  check('detach clan from parent (convert to independent)', pt.clan?.parent_clan_id === null);
  const ename = 'قومیت‌آزمون ' + Date.now().toString().slice(-3);
  const er = await fetch(`${BASE}/api/ethnicities`, { method: 'POST', headers: H, body: JSON.stringify({ name: ename, color: '#88ccaa' }) });
  check('create new ethnicity', er.status === 200);

  // login admin UI
  await page.goto(`${BASE}/#/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-login-card');
  await page.locator('.pf-login-card input[type="email"]').fill('admin@nasab.local');
  await page.locator('.pf-login-card input[type="password"]').fill(seedPw('admin@nasab.local'));
  await page.locator('.pf-login-card button[type=submit]').click();
  await page.waitForSelector('.pf-admin', { timeout: 12000 });
  await wait(500);

  // clans page: new clan / new ethnicity buttons and modal
  await page.goto(`${BASE}/#/clans`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-clan-card');
  await wait(600);
  check('clans page has new clan & new ethnicity buttons for super admin', (await page.locator('.pf-btn', { hasText: '+ طایفه‌ی جدید' }).count()) === 1 && (await page.locator('.pf-btn', { hasText: '+ قومیت جدید' }).count()) === 1);
  await page.locator('.pf-btn', { hasText: '+ طایفه‌ی جدید' }).click();
  await page.waitForSelector('#clans-page-form');
  check('new clan modal has parent clan & ethnicity selectors', (await page.locator('#clans-page-form select').count()) === 2);
  await page.locator('.pf-modal .pf-icon-btn').first().click();
  await wait(300);
  await page.locator('.pf-btn', { hasText: '+ قومیت جدید' }).click();
  await page.waitForSelector('#eth-form');
  check('new ethnicity modal opens', (await page.locator('#eth-form input').count()) >= 2);
  await page.locator('.pf-modal .pf-icon-btn').first().click();
  await wait(300);

  // explorer: clicking a name only selects the person (filter panel removed in v1.11/v1.12)
  await page.goto(`${BASE}/#/explorer`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.asteroid-label:visible', { timeout: 20000 });
  await wait(2600);
  await page.locator('.asteroid-label:visible .al-name').first().click();
  await wait(700);
  check('clicking a name no longer opens the removed filter panel', (await page.locator('.card-filter-panel').count()) === 0 && (await page.locator('.asteroid-label.is-dim').count()) === 0);
  await page.screenshot({ path: 'qa/v19-explorer.png' });

  // clan explorer: new main-branch (trunk) option was removed in v1.13
  await page.goto(`${BASE}/#/clan/121`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.asteroid-label:visible', { timeout: 20000 });
  await wait(2400);
  check('clan explorer no longer offers new main-branch (trunk) option', (await page.locator('.topbar .btn', { hasText: 'شاخه اصلی' }).count()) === 0);
} catch (err) { failed++; results.push('FAIL  unexpected — ' + (err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err)); }
console.log(results.join('\n'));
console.log('\nERRORS: ' + (errors.length ? [...new Set(errors)].slice(0, 5).join('\n') : 'none'));
console.log(`\nSUMMARY: ${results.filter((r) => r.startsWith('PASS')).length} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
