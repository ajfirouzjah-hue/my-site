// v1.19 end-to-end checks: «تنظیم دوربین» button next to «کارت‌ها / سیارک‌ها», floating camera
// panel (angle + zoom), permanent persistence, open/close without blocking the scene.
import { chromium } from 'playwright-core';
import fs from 'node:fs';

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
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'fa-IR' });
  await ctx.addInitScript(() => {
    try {
      if (!sessionStorage.getItem('v119-init')) {
        sessionStorage.setItem('v119-init', '1');
        localStorage.setItem('nasab-family-v1', JSON.stringify({ state: { theme: 'tree-vertical', displayMode: 'asteroids', autoRotate: false }, version: 1 }));
      }
    } catch { /* ignore */ }
  });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 160)); });
  const wait = (ms) => page.waitForTimeout(ms);
  const state = async () => page.evaluate(() => { try { return JSON.parse(localStorage.getItem('nasab-family-v1') || '{}').state || {}; } catch { return {}; } });
  const measure = async () => page.locator('.card-slot').evaluateAll((els) => {
    const pts = els.filter((e) => e.style.visibility !== 'hidden' && !e.style.transform.includes('-9999')).map((e) => { const m = /translate3d\(([-\d.]+)px,\s*([-\d.]+)px/.exec(e.style.transform); return m ? [+m[1], +m[2]] : null; }).filter(Boolean);
    if (pts.length < 4) return { spanX: 0, spanY: 0, n: 0 };
    const xs = pts.map((v) => v[0]), ys = pts.map((v) => v[1]);
    return { spanX: Math.max(...xs) - Math.min(...xs), spanY: Math.max(...ys) - Math.min(...ys), cx: xs.reduce((s2, v) => s2 + v, 0) / xs.length, cy: ys.reduce((s2, v) => s2 + v, 0) / ys.length, n: pts.length };
  });
  const setRange = async (label, val) => {
    await page.locator(`.pf-camera-panel input[aria-label="${label}"]`).evaluate((el, v) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
      setter.call(el, String(v));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
    }, val);
  };

  await page.goto(`${BASE}/#/explorer`, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.asteroid-label:visible', { timeout: 25000 });
  await wait(3000);

  // ---------- button next to mode toggle ----------
  const toggleBtn = page.locator('.top-actions button', { hasText: 'تنظیم دوربین' });
  const modeTexts = await page.locator('.mode-toggle button').allInnerTexts();
  const adjacent = await page.evaluate(() => { const m = document.querySelector('.mode-toggle'); const n = m && m.nextElementSibling; return n ? (n.textContent || '').trim() : ''; });
  check('«تنظیم دوربین» button sits right next to «کارت‌ها» and «سیارک‌ها»', (await toggleBtn.count()) === 1 && modeTexts.some((t) => t.includes('کارت‌ها')) && modeTexts.some((t) => t.includes('سیارک‌ها')) && adjacent.includes('تنظیم دوربین'), adjacent);
  check('camera panel is closed by default', (await page.locator('.pf-camera-panel').count()) === 0);

  // ---------- open / close panel ----------
  await toggleBtn.click();
  await page.waitForSelector('.pf-camera-panel', { timeout: 5000 });
  const panel0 = await page.locator('.pf-camera-panel').innerText();
  const box = await page.locator('.pf-camera-panel').boundingBox();
  check('panel opens with camera angle + zoom controls for the active view', panel0.includes('تنظیم دوربین') && panel0.includes('زاویه دوربین') && panel0.includes('میزان بزرگنمایی') && panel0.includes('درخت شاخه‌وبرگ') && panel0.includes('۳°') && panel0.includes('۱۰۰٪') && (await page.locator('.pf-camera-panel input[type=range]').count()) === 2);
  check('panel is small and docked beside the scene (not covering the view)', Boolean(box) && box.width <= 300 && box.height <= 330 && box.x > 1000, box ? `w=${Math.round(box.width)} h=${Math.round(box.height)} x=${Math.round(box.x)}` : 'no box');
  await toggleBtn.click();
  await wait(250);
  check('clicking the button again closes the panel', (await page.locator('.pf-camera-panel').count()) === 0);
  await toggleBtn.click();
  await page.waitForSelector('.pf-camera-panel', { timeout: 5000 });
  await page.locator('.pf-camera-panel .pf-camera-close').click();
  await wait(250);
  check('panel close (✕) button hides it without touching the scene', (await page.locator('.pf-camera-panel').count()) === 0 && (await page.locator('.scene-wrap canvas').count()) === 1);
  await toggleBtn.click();
  await page.waitForSelector('.pf-camera-panel', { timeout: 5000 });

  // ---------- zoom: permanent + visible effect ----------
  const m0 = await measure();
  await setRange('میزان بزرگنمایی', 150);
  await wait(1500);
  const mZoom = await measure();
  const stZoom = await state();
  check('zoom slider enlarges the view and stores the value', mZoom.spanX > m0.spanX * 1.15 && stZoom.zoomByTheme && stZoom.zoomByTheme['tree-vertical'] === 1.5 && (await page.locator('.pf-camera-panel').innerText()).includes('۱۵۰٪'), `spanX ${Math.round(m0.spanX)} → ${Math.round(mZoom.spanX)}`);

  // ---------- angle: permanent + visible effect ----------
  await setRange('زاویه دوربین', 45);
  await wait(1500);
  const mAngle = await measure();
  const stAngle = await state();
  const posBefore = JSON.stringify(await page.locator('.card-slot').evaluateAll((els) => els.slice(0, 8).map((e) => e.style.transform)));
  await setRange('زاویه دوربین', 30);
  await wait(1300);
  const posAfter = JSON.stringify(await page.locator('.card-slot').evaluateAll((els) => els.slice(0, 8).map((e) => e.style.transform)));
  await setRange('زاویه دوربین', 45);
  await wait(1300);
  check('angle slider tilts the camera and stores the value', stAngle.treeAngle === 45 && (await page.locator('.pf-camera-panel').innerText()).includes('۴۵°') && posBefore !== posAfter, `spanY ${Math.round(m0.spanY)} → ${Math.round(mAngle.spanY)}`);
  await page.screenshot({ path: 'qa/v119-camera-panel.png', fullPage: false });

  // ---------- scene remains interactive while the panel is open ----------
  const a = await measure();
  await page.mouse.move(360, 300); await page.mouse.down(); await page.mouse.move(470, 340, { steps: 8 }); await page.mouse.up();
  await wait(800);
  const b = await measure();
  const moved = Math.hypot(b.cx - a.cx, b.cy - a.cy);
  check('scene stays interactive (pan) while the panel is open', moved > 8, `centroid moved ${Math.round(moved)}px`);

  // ---------- persistence after reload ----------
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.asteroid-label:visible', { timeout: 25000 });
  await wait(3000);
  check('panel stays closed after reload (does not cover the view)', (await page.locator('.pf-camera-panel').count()) === 0);
  await toggleBtn.click();
  await page.waitForSelector('.pf-camera-panel', { timeout: 5000 });
  const panelReload = await page.locator('.pf-camera-panel').innerText();
  const mReload = await measure();
  check('saved camera angle + zoom survive a full page reload', panelReload.includes('۴۵°') && panelReload.includes('۱۵۰٪') && Math.abs(mReload.spanX - mZoom.spanX) / mZoom.spanX < 0.12, `spanX reload=${Math.round(mReload.spanX)} zoomed=${Math.round(mZoom.spanX)}`);

  // ---------- per-theme storage: galaxy keeps its own angle/zoom ----------
  await page.locator('.theme-btn', { hasText: 'کهکشان' }).click();
  await wait(2600);
  const galaxyPanel = await page.locator('.pf-camera-panel').innerText();
  check('galaxy view shows its own defaults in the same panel', galaxyPanel.includes('کهکشان طایفه') && galaxyPanel.includes('۳۰°') && galaxyPanel.includes('۱۰۰٪'));
  await setRange('زاویه دوربین', 22);
  await wait(1200);
  await setRange('میزان بزرگنمایی', 120);
  await wait(1400);
  const stGalaxy = await state();
  check('galaxy angle/zoom are saved separately from the tree view', stGalaxy.galaxyAngle === 22 && stGalaxy.zoomByTheme.galaxy === 1.2 && stGalaxy.treeAngle === 45 && stGalaxy.zoomByTheme['tree-vertical'] === 1.5, JSON.stringify({ g: stGalaxy.galaxyAngle, gz: stGalaxy.zoomByTheme?.galaxy, t: stGalaxy.treeAngle, tz: stGalaxy.zoomByTheme?.['tree-vertical'] }));
  await page.locator('.theme-btn', { hasText: 'درخت' }).click();
  await wait(2400);
  const treeAgain = await page.locator('.pf-camera-panel').innerText();
  check('switching back to the tree restores the tree camera settings', treeAgain.includes('درخت شاخه‌وبرگ') && treeAgain.includes('۴۵°') && treeAgain.includes('۱۵۰٪'));

  // ---------- reset (current view only) ----------
  await page.locator('.pf-camera-panel button', { hasText: 'بازنشانی' }).click();
  await wait(1500);
  const stReset = await state();
  check('reset restores the tree defaults and leaves galaxy settings untouched', (await page.locator('.pf-camera-panel').innerText()).includes('۳°') && stReset.treeAngle === 3 && stReset.zoomByTheme['tree-vertical'] === 1 && stReset.galaxyAngle === 22 && stReset.zoomByTheme.galaxy === 1.2);
  await ctx.close();
} catch (err) {
  failed++;
  results.push('FAIL  unexpected — ' + (err && err.stack ? err.stack.split('\n').slice(0, 4).join(' | ') : err));
}
console.log(results.join('\n'));
console.log('\nERRORS: ' + (errors.length ? [...new Set(errors)].slice(0, 6).join('\n') : 'none'));
console.log(`\nSUMMARY: ${results.filter((r) => r.startsWith('PASS')).length} passed, ${failed} failed`);
await browser.close();
process.exit(failed ? 1 : 0);
