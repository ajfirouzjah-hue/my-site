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
  // login as super admin
  await page.goto(`${BASE}/#/login`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-login-card');
  await page.locator('.pf-login-card input[type="email"]').fill('admin@nasab.local');
  await page.locator('.pf-login-card input[type="password"]').fill(seedPw('admin@nasab.local'));
  await page.locator('.pf-login-card button[type=submit]').click();
  await page.waitForSelector('.pf-admin', { timeout: 12000 });
  await wait(600);

  // admin/clans: open Adabi members panel
  await page.goto(`${BASE}/#/admin/clans`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-table tbody tr', { timeout: 10000 });
  await wait(600);
  const adabiRow = page.locator('.pf-table tbody tr', { hasText: 'ادبی' }).first();
  check('clans admin table has members button for Adabi', (await adabiRow.locator('button[title="اعضای طایفه (مشاهده، تأیید، ویرایش)"]').count()) === 1);
  await adabiRow.locator('button[title="اعضای طایفه (مشاهده، تأیید، ویرایش)"]').click();
  await page.waitForSelector('.pf-modal .pf-table tbody tr', { timeout: 10000 });
  await wait(500);
  check('clan members panel lists members', (await page.locator('.pf-modal .pf-table tbody tr').count()) >= 5, `rows=${await page.locator('.pf-modal .pf-table tbody tr').count()}`);
  // edit first member from panel
  await page.locator('.pf-modal .pf-table tbody tr').first().locator('button[title="ویرایش کارت و ارتباطات"]').click();
  await page.waitForSelector('.pf-modal.is-wide');
  await wait(900);
  const wide = page.locator('.pf-modal.is-wide').last();
  const fnameInput = wide.locator('input').first();
  const lnameInput = wide.locator('input').nth(1);
  const oldFirst = await fnameInput.inputValue();
  check('edit modal exposes first & last name', (await fnameInput.count()) === 1 && (await lnameInput.count()) === 1 && oldFirst.length > 0, oldFirst);
  const newFirst = oldFirst + '‌تست';
  await fnameInput.fill(newFirst);
  await wide.locator('button[type=submit]', { hasText: 'ذخیره‌ی تغییرات کارت' }).click();
  await wait(1200);
  check('name edit saved and reflected in panel', (await page.locator('.pf-modal .pf-table').last().innerText()).includes(newFirst), newFirst);
  // relation linking via UI: create new child
  const relTypeBtn = wide.locator('.pf-modal-body .pf-btn.sm', { hasText: 'فرزند' }).first();
  await relTypeBtn.click();
  await wait(300);
  const linkNewPanel = wide.locator('.pf-panel').filter({ hasText: 'یا ساخت عضو جدید' }).first();
  const newInputs = linkNewPanel.locator('input');
  const childName = 'فرزند' + Date.now().toString().slice(-4);
  await newInputs.nth(0).fill(childName);
  await newInputs.nth(1).fill('ادبی');
  await linkNewPanel.locator('.pf-btn', { hasText: 'ساخت و اتصال' }).click();
  await wait(1300);
  check('new child created and linked from edit modal', (await wide.innerText()).includes(childName));
  await page.screenshot({ path: 'qa/v17-member-edit.png' });
  // close modals
  await wide.locator('.pf-modal-head .pf-icon-btn').click();
  await wait(400);
  await page.locator('.pf-modal .pf-modal-foot .pf-btn.ghost', { hasText: 'بستن' }).click();
  await wait(300);

  // explorer card direct edit
  await page.goto(`${BASE}/#/clan/121`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.asteroid-label:visible', { timeout: 20000 });
  await wait(2200);
  await page.locator('.asteroid-label:visible').first().click();
  await wait(900);
  const editBtn = page.locator('.panel-actions .btn', { hasText: 'ویرایش کارت' });
  check('person card offers direct edit in clan explorer', (await editBtn.count()) === 1);
  await editBtn.click();
  await page.waitForSelector('.pf-modal.is-wide');
  await wait(900);
  check('explorer edit modal has first/last name + relations section', (await page.locator('.pf-modal.is-wide input').first().count()) === 1 && (await page.locator('.pf-modal.is-wide').innerText()).includes('اعضای متصل'));
  await page.screenshot({ path: 'qa/v17-explorer-edit.png' });
} catch (err) { failed++; results.push('FAIL  unexpected — ' + (err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err)); }
console.log(results.join('\n'));
console.log('\nERRORS: ' + (errors.length ? [...new Set(errors)].slice(0, 5).join('\n') : 'none'));
console.log(`\nSUMMARY: ${results.filter((r) => r.startsWith('PASS')).length} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
