import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve('qa');
fs.mkdirSync(OUT, { recursive: true });
const URL = process.env.QA_URL || 'http://127.0.0.1:8787/#/explorer';
const mode = process.argv[2] || 'themes';

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'],
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'fa-IR' });
const page = await ctx.newPage();
const logs = [];
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') logs.push(`[${m.type()}] ${m.text()}`);
});
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));

await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.card-slot', { timeout: 30000 });
await page.waitForTimeout(1800);
if (await page.locator('.mode-toggle button').count()) {
  await page.locator('.mode-toggle button').first().click();
  await page.waitForSelector('.person-card', { timeout: 15000 });
}
await page.waitForTimeout(2800);

if (mode === 'themes') {
  await page.screenshot({ path: path.join(OUT, '01-tree-vertical.png') });
  // click a card in the middle
  const card = page.locator('.person-card', { hasText: 'آرش نَسَبی' }).first();
  if (await card.count()) {
    await card.click({ force: true });
    await page.waitForTimeout(2200);
    await page.screenshot({ path: path.join(OUT, '02-selected.png') });
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
  }
  const names = ['tree-vertical', 'tree-horizontal', 'solar', 'galaxy', 'timeline', 'city', 'forest', 'carousel'];
  const buttons = page.locator('.theme-btn');
  const count = await buttons.count();
  console.log('theme buttons:', count);
  for (let i = 0; i < count; i++) {
    await buttons.nth(i).click({ force: true });
    await page.waitForTimeout(2600);
    await page.screenshot({ path: path.join(OUT, `${String(i + 3).padStart(2, '0')}-${names[i] ?? i}.png`) });
  }
}

console.log('cards:', await page.locator('.person-card').count());
console.log('canvas:', await page.locator('canvas').count());
console.log('LOGS:\n' + (logs.length ? logs.join('\n') : '(none)'));
await browser.close();
