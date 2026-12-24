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
  // 1) demo explorer: depth tabs + compare checkboxes + compare bar
  await page.goto(`${BASE}/#/explorer`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.asteroid-label:visible', { timeout: 20000 });
  await wait(2500);
  await page.locator('.asteroid-label:visible', { hasText: 'آرش' }).first().click();
  await wait(900);
  const tabs = page.locator('.panel-rel-tabs button');
  check('detail panel shows 3-gen / 4-5-gen tabs', (await tabs.count()) === 2 && (await tabs.nth(0).innerText()).includes('تا ۳ نسل') && (await tabs.nth(1).innerText()).includes('نسل ۴ و ۵'));
  const picks = page.locator('.panel-relations .rel-pick');
  check('selection checkboxes & compare bar removed (v1.12)', (await picks.count()) === 0 && (await page.locator('.compare-bar').count()) === 0 && (await page.locator('.panel-compare').count()) === 0, `picks=${await picks.count()}`);
  await page.screenshot({ path: 'qa/v18-panel.png' });
  await tabs.nth(1).click();
  await wait(300);
  check('far-generation tab switches content', (await page.locator('.panel-relations').innerText()).includes('نسل‌های ۴ و ۵') || (await page.locator('.panel-relations').innerText()).includes('فاصله'));

  // 2) admin: bulk family creation + transfer UI present
  await page.goto(`${BASE}/#/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-login-card');
  await page.locator('.pf-login-card input[type="email"]').fill('admin@nasab.local');
  await page.locator('.pf-login-card input[type="password"]').fill(seedPw('admin@nasab.local'));
  await page.locator('.pf-login-card button[type=submit]').click();
  await page.waitForSelector('.pf-admin', { timeout: 12000 });
  await wait(500);
  await page.goto(`${BASE}/#/admin/clans`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-table tbody tr', { timeout: 10000 });
  await wait(500);
  const row = page.locator('.pf-table tbody tr', { hasText: 'ادبی' }).first();
  await row.locator('button[title="اعضای طایفه (مشاهده، تأیید، ویرایش)"]').click();
  await page.waitForSelector('.pf-modal .pf-table tbody tr', { timeout: 10000 });
  await wait(400);
  await page.locator('.pf-modal .pf-table tbody tr').first().locator('button[title="ویرایش کارت و ارتباطات"]').click();
  await page.waitForSelector('.pf-modal.is-wide');
  await wait(900);
  const wide = page.locator('.pf-modal.is-wide').last();
  const text = await wide.innerText();
  check('edit modal exposes bulk add-family and transfer sections', text.includes('افزودن یک‌جای اعضای خانواده') && text.includes('انتقال عضو به طایفه‌ی دیگر') && (await wide.locator('select[aria-label="طایفه‌ی مقصد"] option').count()) > 50);
  // fill spouse + child and submit
  const panels = wide.locator('.pf-panel');
  const spousePanel = panels.filter({ hasText: 'همسر جدید' }).first();
  await spousePanel.locator('input').nth(0).fill('همسرتست');
  const childPanel = panels.filter({ hasText: 'فرزندان جدید' }).first();
  await childPanel.locator('input').nth(0).fill('فرزندتست');
  await wide.locator('.pf-btn.gold', { hasText: 'ساخت همسر و فرزندان' }).click();
  await wait(1500);
  check('bulk family created from UI', (await wide.innerText()).includes('همسرتست') && (await wide.innerText()).includes('فرزندتست'));
  await page.screenshot({ path: 'qa/v18-family-transfer.png' });
} catch (err) { failed++; results.push('FAIL  unexpected — ' + (err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err)); }
console.log(results.join('\n'));
console.log('\nERRORS: ' + (errors.length ? [...new Set(errors)].slice(0, 5).join('\n') : 'none'));
console.log(`\nSUMMARY: ${results.filter((r) => r.startsWith('PASS')).length} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
