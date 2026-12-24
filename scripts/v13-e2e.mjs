import { chromium } from 'playwright-core';
import fs from 'node:fs';
const BASE = process.env.PLATFORM_URL || 'http://127.0.0.1:8787';
fs.mkdirSync('qa', { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-gpu-sandbox'] });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fa-IR' })).newPage();
const results = []; let failed = 0;
const check = (n, c, e = '') => { results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${e ? ' — ' + e : ''}`); if (!c) failed++; };
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 150)); });
const wait = (ms) => page.waitForTimeout(ms);
try {
  const galaxy = await (await fetch(`${BASE}/api/galaxy`)).json();
  check('galaxy: Adabi family + planets for every public member', (galaxy.clans[0].slug === 'adabi' || galaxy.clans.some((c) => c.slug === 'adabi')) && galaxy.planets.length > 1000, `planets=${galaxy.planets.length}`);
  const places = await (await fetch(`${BASE}/api/places?q=${encodeURIComponent('آمل')}`)).json();
  check('places search returns Mazandaran county', places.items.some((p) => p.name === 'آمل' && p.type === 'county'));
  const eths = await (await fetch(`${BASE}/api/ethnicities`)).json();
  check('ethnicities API has 6 ethnic groups', eths.items.length === 6);
  const largest = await (await fetch(`${BASE}/api/clans?sort=largest&limit=1`)).json();
  const smallest = await (await fetch(`${BASE}/api/clans?sort=smallest&limit=1`)).json();
  check('tribe size sorting works', largest.items[0].member_count >= smallest.items[0].member_count && smallest.items[0].member_count < 20, `${largest.items[0].member_count} vs ${smallest.items[0].member_count}`);
  const adabi = galaxy.clans.find((c) => c.slug === 'adabi');
  const details = await (await fetch(`${BASE}/api/clans/${adabi.id}/details`)).json();
  check('Adabon details: subtribes, tags, martyrs, honors, residences', details.sub_tribes.length === 2 && details.origin_tags.length >= 3 && details.martyrs.length >= 1 && details.honors.length >= 1 && details.residences.length >= 1);
  const exp = await (await fetch(`${BASE}/api/clans/${adabi.id}/export`)).json();
  check('tribe export bundle valid', exp.format === 'nasab-tribe-v1' && exp.members.length > 10 && exp.relations.length > 5);

  await page.goto(`${BASE}/#/clans`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-clan-card');
  await wait(900);
  const firstCard = await page.locator('.pf-clan-card').first().innerText();
  check('clans page lists Adabi first', firstCard.includes('ادبی'));
  await page.locator('select[aria-label="مرتب‌سازی بر اساس اندازه‌ی طایفه"]').selectOption('smallest');
  await wait(900);
  check('smallest filter changes order', !(await page.locator('.pf-clan-card').first().innerText()).includes('ادبی'));
  await page.screenshot({ path: 'qa/v13-clans.png' });

  await page.goto(`${BASE}/#/tribe/${adabi.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-tribe-hero');
  await wait(800);
  const tribeText = await page.locator('.pf-tribe-page').innerText();
  check('tribe page shows tags, martyrs/honors, residences, subtribes', tribeText.includes('خاستگاه') && tribeText.includes('شهدا') && tribeText.includes('سکونتگاه') && tribeText.includes('زیرطایفه'));
  check('tribe page has export button', (await page.locator('.pf-tribe-actions .pf-btn', { hasText: 'خروجی طایفه' }).count()) === 1);
  await page.screenshot({ path: 'qa/v13-tribe-adabon.png' });

  await page.goto(`${BASE}/#/galaxy`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-galaxy-label', { state: 'attached', timeout: 20000 });
  await wait(4500);
  check('galaxy has ethnicity selector and planets', (await page.locator('select[aria-label="انتخاب قومیت"] option').count()) >= 6 && (await page.locator('.pf-galaxy canvas').count()) === 1);
  await page.screenshot({ path: 'qa/v13-galaxy.png' });

  await page.goto(`${BASE}/#/clan/${adabi.id}`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.asteroid-label', { timeout: 20000 });
  await wait(3200);
  await page.locator('.asteroid-label:visible').first().click();
  await wait(1000);
  const btns = await page.locator('.panel-actions .btn').allInnerTexts();
  check('person card offers add forward/backward', btns.some((t) => t.includes('جلوتر')) && btns.some((t) => t.includes('عقب‌تر')), btns.join(' | '));
} catch (err) {
  failed++; results.push('FAIL  unexpected — ' + (err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err));
}
console.log(results.join('\n'));
console.log('\nERRORS: ' + (errors.length ? [...new Set(errors)].slice(0, 5).join('\n') : 'none'));
console.log(`\nSUMMARY: ${results.filter((r) => r.startsWith('PASS')).length} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
