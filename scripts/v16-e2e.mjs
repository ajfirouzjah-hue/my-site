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
  const vd = await (await fetch(`${BASE}/api/villages/41`)).json();
  check('village API: officials (dehyar + council) & announcements', vd.officials.length >= 4 && vd.dehyar && vd.council_chair && vd.announcements.length >= 2, `officials=${vd.officials.length}`);

  // login admin
  await page.goto(`${BASE}/#/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-login-card');
  await page.locator('.pf-login-card input[type="email"]').fill('admin@nasab.local');
  await page.locator('.pf-login-card input[type="password"]').fill(seedPw('admin@nasab.local'));
  await page.locator('.pf-login-card button[type=submit]').click();
  await page.waitForSelector('.pf-admin', { timeout: 12000 });
  await wait(600);

  // villages page was removed in v1.16 (API and village data remain for other modules)
  await page.goto(`${BASE}/#/villages`, { waitUntil: 'domcontentloaded' });
  await wait(800);
  check('villages page removed (not-found) while village API still works', (await page.locator('.pf-notfound').count()) === 1 && (await page.locator('.pf-village-card').count()) === 0 && vd.village && vd.officials.length >= 4);

  // clan explorer header + breadcrumb
  await page.goto(`${BASE}/#/clan/121`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.asteroid-label', { timeout: 20000 });
  await wait(2200);
  check('clan explorer has platform header + breadcrumb', (await page.locator('.pf-explorer-shell .pf-nav').count()) === 1 && (await page.locator('.pf-breadcrumb').innerText()).includes('ادبی') && (await page.locator('.pf-explorer-frame .app').count()) === 1);

  // ancient tree page was removed in v1.12
  await page.goto(`${BASE}/#/ancient-tree`, { waitUntil: 'domcontentloaded' });
  await wait(900);
  check('removed ancient-tree route shows not-found page', (await page.locator('.pf-notfound').count()) === 1 && (await page.locator('.pf-ancient-tree').count()) === 0);

  // demo vertical tree: root (gen 0) at the bottom, descendants above
  await page.goto(`${BASE}/#/explorer`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.asteroid-label', { timeout: 20000 });
  await wait(3000);
  const pos = await page.evaluate(() => {
    const get = (txt) => { const el = [...document.querySelectorAll('.asteroid-label')].find((e) => e.innerText.includes(txt)); if (!el) return null; const r = el.getBoundingClientRect(); return { top: Math.round(r.top), left: Math.round(r.left) }; };
    return { root: get('حاج محمود'), child: get('آرش') };
  });
  check('vertical tree puts founder at the bottom (root) and descendants upward', Boolean(pos.root && pos.child) && pos.root.top > pos.child.top, JSON.stringify(pos));
} catch (err) { failed++; results.push('FAIL  unexpected — ' + (err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err)); }
console.log(results.join('\n'));
console.log('\nERRORS: ' + (errors.length ? [...new Set(errors)].slice(0, 5).join('\n') : 'none'));
console.log(`\nSUMMARY: ${results.filter((r) => r.startsWith('PASS')).length} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
