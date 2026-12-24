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
  await wait(700);

  // multi-calendar date input (Jalali 1403/01/01 -> Gregorian 2024-03-20)
  await page.getByRole('button', { name: 'اعضا', exact: true }).click();
  await page.waitForSelector('.pf-table tbody tr', { timeout: 10000 });
  await wait(500);
  await page.locator('.pf-toolbar .pf-btn.gold', { hasText: 'افزودن عضو' }).click();
  await page.waitForSelector('#member-form');
  const inputs = page.locator('#member-form input');
  await inputs.nth(0).fill('تاریخ‌آزمون');
  await inputs.nth(1).fill('تقویم');
  const calSelects = page.locator('#member-form .pf-cal-date select');
  check('member form has 2 calendar selectors (birth/death)', (await calSelects.count()) === 2);
  await calSelects.nth(0).selectOption('jalali');
  await inputs.nth(3).fill('1403/01/01');
  await page.locator('button[form="member-form"]').click();
  await wait(1300);
  await page.locator('.pf-toolbar .pf-search-box input').fill('تاریخ‌آزمون');
  await page.locator('.pf-toolbar .pf-search-box .pf-btn').click();
  await wait(900);
  const rowText = await page.locator('.pf-table tbody').innerText();
  check('Jalali date 1403/01/01 saved as Gregorian 2024-03-20', rowText.includes('تاریخ‌آزمون') && rowText.includes('۲۰۲۴-۰۳-۲۰'), rowText.slice(0, 80).replace(/\n/g, ' | '));

  // admin tabs: changes & requests
  await page.getByRole('button', { name: 'تغییرات اعضا', exact: true }).click();
  await page.waitForSelector('.pf-table tbody tr', { timeout: 10000 });
  await wait(500);
  check('changes tab lists activity with filters', (await page.locator('.pf-table tbody tr').count()) > 0 && (await page.locator('select[aria-label="فیلتر شخص"]').count()) === 1);
  await page.getByRole('button', { name: 'درخواست‌های ویرایش کارت', exact: true }).click();
  await wait(500);
  check('profile edit requests tab renders', (await page.locator('.pf-tab').innerText()).includes('درخواست'));

  // clan managers modal on clans page
  await page.getByRole('button', { name: 'طوایف', exact: true }).click();
  await page.waitForSelector('.pf-table tbody tr', { timeout: 10000 });
  await wait(500);
  check('super admin sees bulk export/import buttons', (await page.locator('.pf-toolbar .pf-btn', { hasText: 'خروجی کل مجموعه' }).count()) === 1 && (await page.locator('.pf-toolbar .pf-btn', { hasText: 'ورود دسته‌ای داده' }).count()) === 1);
  await page.goto(`${BASE}/#/clans`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-clan-card');
  await wait(700);
  const firstCard = page.locator('.pf-clan-card').first();
  check('clan cards have managers button for admin', (await firstCard.locator('button', { hasText: 'انتخاب مسئولان بروزرسانی' }).count()) === 1);
  await firstCard.locator('button', { hasText: 'انتخاب مسئولان بروزرسانی' }).click();
  await page.waitForSelector('.pf-modal');
  await wait(600);
  const opts = page.locator('.pf-modal .pf-elder-option');
  check('managers modal lists users', (await opts.count()) >= 3, `users=${await opts.count()}`);
  await opts.first().locator('input').check();
  await page.locator('.pf-modal .pf-btn.gold', { hasText: 'ذخیره‌ی مسئولان' }).click();
  await wait(1000);
  check('manager saved and shown on clan card', (await page.locator('.pf-clan-card').first().innerText()).includes('مسئولان بروزرسانی'));

  // galaxy quick edit
  await page.goto(`${BASE}/#/galaxy`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-galaxy canvas', { timeout: 20000 });
  await wait(3200);
  await page.locator('.pf-galaxy-search input').fill('ادبی');
  await wait(300);
  await page.locator('.pf-galaxy-search .pf-btn').click();
  await wait(1400);
  const quickEditBtn = page.locator('.pf-galaxy-panel .pf-btn', { hasText: 'ویرایش سریع طایفه' });
  check('galaxy panel offers quick edit for authorized admin', (await quickEditBtn.count()) === 1);
  if (await quickEditBtn.count()) {
    await quickEditBtn.click();
    await page.waitForSelector('.pf-modal');
    const ta = page.locator('.pf-modal textarea').first();
    await ta.fill((await ta.inputValue()) + ' [ویرایش از کهکشان]');
    await page.locator('.pf-modal .pf-btn.gold', { hasText: 'ذخیره' }).click();
    await wait(1000);
    const details = await (await fetch(`${BASE}/api/clans/121/details`)).json();
    check('galaxy quick edit saved tribe description', details.clan.description.includes('[ویرایش از کهکشان]'));
  }
} catch (err) { failed++; results.push('FAIL  unexpected — ' + (err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err)); }
console.log(results.join('\n'));
console.log('\nERRORS: ' + (errors.length ? [...new Set(errors)].slice(0, 5).join('\n') : 'none'));
console.log(`\nSUMMARY: ${results.filter((r) => r.startsWith('PASS')).length} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
