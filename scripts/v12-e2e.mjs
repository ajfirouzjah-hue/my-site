// UI regression tests (originally v1.2): main galaxy, theme dock, villages, tribe page,
// quick-add entry points and removed routes. Updated for the current 1.14 UI.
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
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fa-IR' });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 180)); });
const wait = (ms) => page.waitForTimeout(ms);

try {
  const galaxy = await (await fetch(`${BASE}/api/galaxy`)).json();
  check('galaxy API exposes kinship links', galaxy.links.length > 100, `links=${galaxy.links.length}`);
  const removedTree = await fetch(`${BASE}/api/ancient-tree`);
  check('removed ancient-tree API returns 404', removedTree.status === 404, `status=${removedTree.status}`);

  // main galaxy
  await page.goto(`${BASE}/#/galaxy`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-galaxy-label', { state: 'attached', timeout: 20000 });
  await wait(4000);
  check('main galaxy renders every clan with hidden-by-default labels', (await page.locator('.pf-galaxy-label').count()) === galaxy.clans.length && (await page.locator('.pf-galaxy-label:visible').count()) === 0, `labels=${await page.locator('.pf-galaxy-label').count()} clans=${galaxy.clans.length}`);

  // removed ancient tree route
  await page.goto(`${BASE}/#/ancient-tree`, { waitUntil: 'domcontentloaded' });
  await wait(800);
  check('removed ancient-tree route shows not-found page', (await page.locator('.pf-notfound').count()) === 1 && (await page.locator('.pf-ancient-tree').count()) === 0);

  // theme dock: only vertical tree + clan galaxy remain active
  await page.goto(`${BASE}/#/explorer`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.asteroid-label:visible', { timeout: 20000 });
  await wait(2200);
  const themeLabels = await page.locator('.theme-btn').allInnerTexts();
  check('only 2 active views remain (vertical tree, clan galaxy)', themeLabels.length === 2 && !themeLabels.some((t) => /شهر|باغ|چرخ|منظومه|زمان|افقی|سامانه/.test(t)), themeLabels.join(' | ').replace(/\n/g, ' '));

  // villages page was removed in v1.16; the dispersion page remains available standalone
  await page.goto(`${BASE}/#/villages`, { waitUntil: 'domcontentloaded' });
  await wait(800);
  check('removed villages page shows not-found', (await page.locator('.pf-notfound').count()) === 1 && (await page.locator('.pf-village-card').count()) === 0);
  await page.goto(`${BASE}/#/dispersion`, { waitUntil: 'domcontentloaded' });
  await wait(1600);
  check('dispersion page still renders standalone', (await page.locator('.pf-page').count()) === 1 && (await page.locator('.pf-page').innerText()).includes('پراکندگی جمعیت در'));

  // removed relation finder route
  await page.goto(`${BASE}/#/relations`, { waitUntil: 'domcontentloaded' });
  await wait(800);
  check('removed relation-finder route shows not-found page', (await page.locator('.pf-notfound').count()) === 1 && (await page.locator('.pf-relations-page').count()) === 0);

  // tribe page (public view)
  await page.goto(`${BASE}/#/tribe/1`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-tribe-hero', { timeout: 15000 });
  await wait(500);
  check('tribe page shows description, elders and related tribes', (await page.locator('.pf-elder').count()) >= 1 && (await page.locator('.pf-related-item').count()) >= 1);
  check('tribe edit is hidden for guests', (await page.locator('.pf-tribe-actions .pf-btn.gold').count()) === 0);

  // login as super admin, edit tribe description
  await page.goto(`${BASE}/#/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-login-card');
  await page.locator('.pf-login-card input[type="email"]').fill('admin@nasab.local');
  await page.locator('.pf-login-card input[type="password"]').fill(seedPw('admin@nasab.local'));
  await page.locator('.pf-login-card button[type=submit]').click();
  await page.waitForSelector('.pf-admin', { timeout: 12000 });
  await page.goto(`${BASE}/#/tribe/1`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-tribe-hero');
  await wait(900);
  const editBtn = page.locator('.pf-tribe-actions .pf-btn.gold', { hasText: 'ویرایش صفحه' });
  check('admin sees tribe edit button', (await editBtn.count()) === 1);
  await editBtn.click();
  await page.waitForSelector('#tribe-form');
  const desc = page.locator('#tribe-form textarea').first();
  await desc.fill((await desc.inputValue()) + ' — ویرایش آزمایشی');
  await page.locator('button[form="tribe-form"]').click();
  await wait(1200);
  check('tribe description saved', (await page.locator('.pf-tribe-desc').innerText()).includes('ویرایش آزمایشی'));

  // quick-add entry point from a person's card in the clan explorer
  await page.goto(`${BASE}/#/clan/1`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.asteroid-label', { timeout: 20000 });
  await wait(3000);
  await page.locator('.asteroid-label:visible').first().click();
  await wait(1200);
  const quickBtn = page.locator('.panel-actions .btn.primary').first();
  check('detail panel offers quick-add member', (await quickBtn.count()) === 1 && (await quickBtn.innerText()).includes('جلوتر'));
  await page.screenshot({ path: 'qa/clan-panel.png' });
} catch (err) {
  failed += 1;
  results.push('FAIL  unexpected error — ' + (err && err.stack ? err.stack.split('\n').slice(0, 4).join(' | ') : err));
}

console.log(results.join('\n'));
console.log('\nERRORS: ' + (errors.length ? [...new Set(errors)].slice(0, 5).join('\n') : 'none'));
console.log(`\nSUMMARY: ${results.filter((r) => r.startsWith('PASS')).length} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
