// v1.5 main-galaxy tests: standalone full-screen, hidden labels, hover info, Adabi at centre.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
const BASE = process.env.PLATFORM_URL || 'http://127.0.0.1:8787';
fs.mkdirSync('qa', { recursive: true });
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'] });
const results = []; let failed = 0;
const check = (n, c, e = '') => { results.push(`${c ? 'PASS' : 'FAIL'}  ${n}${e ? ' — ' + e : ''}`); if (!c) failed++; };
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fa-IR' });
const page = await ctx.newPage();
const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 150)); });
const wait = (ms) => page.waitForTimeout(ms);
try {
  const galaxy = await (await fetch(`${BASE}/api/galaxy`)).json();
  const radii = galaxy.clans.map((c) => ({ slug: c.slug, r: Math.hypot(c.x, c.z) })).sort((a, b) => a.r - b.r);
  check('API: Adabi is the innermost clan star', radii[0].slug === 'adabi' && radii[0].r < radii[1].r, `${radii[0].slug} r=${radii[0].r.toFixed(2)}`);
  check('API: 120+ clans, 1000+ person planets, kinship links', galaxy.clans.length >= 123 && galaxy.planets.length > 1000 && galaxy.links.length > 100, `clans=${galaxy.clans.length} planets=${galaxy.planets.length}`);

  await page.goto(`${BASE}/#/galaxy`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.pf-galaxy canvas', { timeout: 20000 });
  await wait(4200);
  check('galaxy is a full-page view with platform header + breadcrumb', (await page.locator('.pf-nav').count()) === 1 && (await page.locator('.pf-breadcrumb').innerText()).includes('کهکشان اصلی') && (await page.locator('.pf-galaxy-label').count()) === galaxy.clans.length, `labels=${await page.locator('.pf-galaxy-label').count()}`);
  check('clan labels are hidden by default', (await page.locator('.pf-galaxy-label:visible').count()) === 0);
  await page.screenshot({ path: 'qa/v15-galaxy-hidden.png' });

  // scan mouse positions until a star or planet reacts (hover info card / label)
  let hit = null;
  for (let y = 120; y <= 780 && !hit; y += 22) {
    for (let x = 120; x <= 1320 && !hit; x += 22) {
      await page.mouse.move(x, y);
      const st = await page.evaluate(() => ({ label: document.querySelectorAll('.pf-galaxy-label[style*="visible"]').length, card: !!document.querySelector('.pf-galaxy-card') }));
      if (st.label > 0 || st.card) hit = { x, y, ...st };
    }
  }
  check('hover on a star/planet reveals its info (label or card)', Boolean(hit), hit ? `at ${hit.x},${hit.y}` : 'no hit');
  if (hit) {
    await page.mouse.click(hit.x, hit.y);
    await wait(900);
    check('clicking a star/planet opens info panel/card', (await page.locator('.pf-galaxy-panel').count()) + (await page.locator('.pf-galaxy-card').count()) > 0);
  }
  await page.screenshot({ path: 'qa/v15-galaxy-hover.png' });

  await page.locator('.pf-galaxy-search input').fill('ادبی');
  await wait(300);
  await page.locator('.pf-galaxy-search .pf-btn').click();
  await wait(1600);
  const panelText = await page.locator('.pf-galaxy-panel').innerText();
  check('search selects Adabi family and shows info panel', panelText.includes('ادبی') && panelText.includes('بزرگ'), panelText.slice(0, 60).replace(/\n/g, ' '));

  await page.close();
  const mctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'fa-IR' });
  const m = await mctx.newPage();
  await m.goto(`${BASE}/#/galaxy`, { waitUntil: 'domcontentloaded' });
  await m.waitForSelector('.pf-galaxy canvas', { timeout: 60000 });
  await m.waitForTimeout(3000);
  const overflow = await m.evaluate(() => document.querySelector('.pf-galaxy-page').scrollWidth - document.querySelector('.pf-galaxy-page').clientWidth);
  check('mobile galaxy has header/breadcrumb and no horizontal overflow', (await m.locator('.pf-nav').count()) === 1 && (await m.locator('.pf-breadcrumb').count()) === 1 && overflow <= 2 && (await m.locator('.pf-galaxy-label').count()) === galaxy.clans.length, `overflow=${overflow} labels=${await m.locator('.pf-galaxy-label').count()}`);
  await m.screenshot({ path: 'qa/v15-galaxy-mobile.png' });
  await mctx.close();
} catch (err) { failed++; results.push('FAIL  unexpected — ' + (err && err.stack ? err.stack.split('\n').slice(0, 3).join(' | ') : err)); }
console.log(results.join('\n'));
console.log('\nERRORS: ' + (errors.length ? [...new Set(errors)].slice(0, 5).join('\n') : 'none'));
console.log(`\nSUMMARY: ${results.filter((r) => r.startsWith('PASS')).length} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
