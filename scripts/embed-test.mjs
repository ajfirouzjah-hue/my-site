import { chromium } from 'playwright-core';
import path from 'node:path';

// Tests the embedded build (src/embed.tsx + plugin styles) inside a simulated Obsidian leaf.
// Run `npm run embed:harness` first to rebuild scripts/embed-harness/embed.html.
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'],
});
const page = await (await browser.newContext({ viewport: { width: 1360, height: 860 } })).newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto('file:///' + path.resolve('scripts/embed-harness/embed.html').replace(/\\/g, '/'), { waitUntil: 'load' });
await page.waitForSelector('.card-slot', { timeout: 20000 });
await page.waitForTimeout(3200);
const info = await page.evaluate(() => ({
  cards: document.querySelectorAll('.card-slot').length,
  embed: !!document.querySelector('.nasab-embed'),
  appPos: getComputedStyle(document.querySelector('.nasab-embed .app')).position,
  topbar: (() => {
    const r = document.querySelector('.topbar').getBoundingClientRect();
    const host = document.querySelector('.nasab-embed').getBoundingClientRect();
    return { top: Math.round(r.top), hostTop: Math.round(host.top), width: Math.round(r.width), hostWidth: Math.round(host.width) };
  })(),
}));
console.log(JSON.stringify(info));
await page.locator('.menu-wrap .btn').click();
await page.waitForTimeout(200);
const hasNotes = await page.locator('.menu-item', { hasText: 'یادداشت‌های Obsidian' }).count();
if (hasNotes) {
  await page.locator('.menu-item', { hasText: 'یادداشت‌های Obsidian' }).click();
  await page.waitForTimeout(500);
}
console.log('notes menu item:', hasNotes, 'exported callback:', await page.evaluate(() => window.__exported));
await page.screenshot({ path: 'scripts/embed-harness/embed-test.png' });
console.log('errors:', errs.length ? errs.join(' | ') : 'none');
await browser.close();
