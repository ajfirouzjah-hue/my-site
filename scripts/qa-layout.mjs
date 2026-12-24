import { chromium } from 'playwright-core';
const VIEW = process.env.VIEW === 'mobile' || process.argv[2] === 'mobile' ? { width: 390, height: 844 } : { width: 1440, height: 900 };
const URL = process.env.QA_URL || 'http://127.0.0.1:8787/#/explorer';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader','--enable-unsafe-swiftshader','--ignore-gpu-blocklist','--disable-gpu-sandbox'] });
const page = await (await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1 })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.card-slot', { timeout: 20000 });
await page.waitForTimeout(2000);
if (await page.locator('.mode-toggle button').count()) {
  await page.locator('.mode-toggle button').first().click();
  await page.waitForSelector('.person-card', { timeout: 15000 });
}
await page.waitForTimeout(2600);
const names = ['tree-vertical','tree-horizontal','galaxy'];
const buttons = page.locator('.theme-btn');
const count = await buttons.count();
for (let i = 0; i < count; i++) {
  await buttons.nth(i).click({ force: true });
  await page.waitForTimeout(3200);
  const res = await page.evaluate(() => {
    const rect = (el) => { const b = el.getBoundingClientRect(); return { x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom }; };
    const cards = [...document.querySelectorAll('.card-slot')].filter(e => e.style.visibility === 'visible').map(e => { const c = e.querySelector('.person-card'); return { name: e.querySelector('.pc-name').textContent, ...rect(c) }; }).filter(c => c.x + c.w > 0 && c.x < innerWidth && c.y + c.h > 0 && c.y < innerHeight);
    const overlaps = [];
    for (let a = 0; a < cards.length; a++) for (let b = a + 1; b < cards.length; b++) {
      const A = cards[a], B = cards[b];
      const ox = Math.min(A.r, B.r) - Math.max(A.x, B.x); const oy = Math.min(A.b, B.b) - Math.max(A.y, B.y);
      if (ox > 8 && oy > 8) overlaps.push(`${A.name} × ${B.name} (${Math.round(ox)}×${Math.round(oy)})`);
    }
    const ui = ['.brand', '.search-box', '.top-actions', '.chips', '.theme-dock', '.help-hint', '.view-controls', '.carousel-arrow.is-prev', '.carousel-arrow.is-next'].flatMap(sel => { const el = document.querySelector(sel); return el && getComputedStyle(el).display !== 'none' ? [{ sel, ...rect(el) }] : []; });
    const uiHits = [];
    for (const c of cards) for (const u of ui) { const ox = Math.min(c.r, u.r) - Math.max(c.x, u.x); const oy = Math.min(c.b, u.b) - Math.max(c.y, u.y); if (ox > 8 && oy > 8) uiHits.push(`${c.name} × ${u.sel} (${Math.round(ox)}×${Math.round(oy)})`); }
    const clipped = cards.filter(c => c.x < 2 || c.r > innerWidth - 2 || c.y < 2 || c.b > innerHeight - 2).map(c => c.name);
    return { visible: cards.length, overlaps, uiHits, clipped };
  });
  console.log(`\n== ${names[i]} == visible=${res.visible} overlaps=${res.overlaps.length} uiHits=${res.uiHits.length} clipped=${res.clipped.length}`);
  if (res.overlaps.length) console.log('  overlaps: ' + res.overlaps.join(' | '));
  if (res.uiHits.length) console.log('  uiHits: ' + res.uiHits.join(' | '));
  if (res.clipped.length) console.log('  clipped: ' + res.clipped.join(', '));
}
if (errs.length) console.log('ERRORS', errs.slice(0, 5));
await browser.close();
