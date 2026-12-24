import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';

const URL = process.env.QA_URL || 'http://127.0.0.1:8787/#/explorer';
const OUT = path.resolve('qa');
fs.mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-gpu-sandbox'],
});
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });
const results = [];
const check = (name, cond, extra = '') => { results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`); };
const wait = (ms) => page.waitForTimeout(ms);
const cardCount = () => page.locator('.card-slot').count();

await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('.card-slot', { timeout: 20000 });
await wait(2200);
// the demo opens in asteroid mode by default; switch to rich cards for the legacy card checks
if (await page.locator('.mode-toggle button').count()) {
  await page.locator('.mode-toggle button').first().click();
  await page.waitForSelector('.person-card');
  await wait(800);
}

// 1. initial
check('initial 22 cards', (await cardCount()) === 22, `count=${await cardCount()}`);

// 2. select a card
await page.locator('.person-card', { hasText: 'آرش نَسَبی' }).first().click();
await wait(1800);
check('detail panel opens', await page.locator('.detail-panel.is-open').count() === 1);
check('panel title is Arash', (await page.locator('.detail-panel h2').innerText()).includes('آرش'));
const selectedClasses = await page.locator('.person-card.is-selected').getAttribute('class');
check('selected card marked', Boolean(selectedClasses && selectedClasses.includes('is-selected')));
check('parent cards highlighted', (await page.locator('.person-card.is-parent').count()) === 2, `count=${await page.locator('.person-card.is-parent').count()}`);
check('spouse highlighted', (await page.locator('.person-card.is-spouse').count()) === 1);
check('child cards highlighted', (await page.locator('.person-card.is-child').count()) === 2, `count=${await page.locator('.person-card.is-child').count()}`);
check('unrelated cards dimmed', (await page.locator('.person-card.is-unrelated').count()) > 5);
const relLabels = await page.locator('.rel-chip .rel-label').allInnerTexts();
check('relation labels include parent/spouse/child', relLabels.includes('پدر') && relLabels.includes('مادر') && relLabels.includes('همسر') && relLabels.includes('پسر') && relLabels.includes('دختر'), relLabels.join(','));
await page.screenshot({ path: path.join(OUT, 'e2e-selected.png') });

// 3. click relative chip (spouse Shirin)
await page.locator('.rel-chip', { hasText: 'شیرین' }).first().click();
await wait(1200);
check('relative chip navigates to spouse', (await page.locator('.detail-panel h2').innerText()).includes('شیرین'));

// 4. close panel
await page.locator('.panel-close').click();
await wait(500);
check('panel closes', (await page.locator('.detail-panel.is-open').count()) === 0);
check('selection cleared', (await page.locator('.person-card.is-selected').count()) === 0);

// 5. search + Enter
await page.locator('#nasab-search').click();
await page.locator('#nasab-search').fill('نیلوفر');
await wait(300);
check('search dropdown shows result', (await page.locator('.search-item').count()) >= 1);
await page.locator('#nasab-search').press('Enter');
await wait(1400);
check('search selects person', (await page.locator('.detail-panel h2').innerText()).includes('نیلوفر'));
check('search cleared after jump', (await page.locator('#nasab-search').inputValue()) === '');
await page.locator('.panel-close').click();
await wait(400);

// 6. generation filter
const chip = page.locator('.chip', { hasText: 'نسل ۳' });
await chip.click();
await wait(500);
check('generation filter summary', (await page.locator('.result-summary').innerText()).includes('۷ از ۲۲'), await page.locator('.result-summary').innerText());
check('generation filter dims 15', (await page.locator('.person-card.is-dim').count()) === 15, `dim=${await page.locator('.person-card.is-dim').count()}`);
await chip.click();
await wait(400);
check('generation filter toggles off', (await page.locator('.person-card.is-dim').count()) === 0);

// 7. add person
await page.locator('.top-actions .btn.primary').click();
await page.waitForSelector('.editor-modal');
await page.locator('#ed-name').fill('سارا آزمایشی');
await page.locator('#ed-birth').fill('1990-05-10');
await page.locator('#ed-job').fill('پژوهشگر');
await page.locator('#ed-home').fill('تهران، تجریش');
await page.locator('#ed-note').fill('فرد آزمایشی برای بررسی افزودن کارت.');
await page.screenshot({ path: path.join(OUT, 'e2e-editor.png') });
await page.locator('.editor-modal button[type=submit]').click();
await wait(1500);
check('person added', (await cardCount()) === 23, `count=${await cardCount()}`);
check('new person selected', (await page.locator('.detail-panel h2').innerText()).includes('سارا آزمایشی'));
check('new card exists', (await page.locator('.person-card', { hasText: 'سارا آزمایشی' }).count()) === 1);

// 8. delete the test person
page.once('dialog', (d) => d.accept());
await page.locator('.panel-actions .btn.danger-ghost').click();
await wait(800);
check('person deleted', (await cardCount()) === 22, `count=${await cardCount()}`);

// 9. edit Arash note
await page.locator('.person-card', { hasText: 'آرش نَسَبی' }).first().click();
await wait(1200);
await page.locator('.panel-actions .btn.primary').click();
await page.waitForSelector('.editor-modal');
await page.locator('#ed-note').fill('یادداشت ویرایش‌شده برای آزمون.');
await page.locator('.editor-modal button[type=submit]').click();
await wait(1400);
const arashCard = page.locator('.person-card', { hasText: 'آرش نَسَبی' }).first();
check('edit persisted on card', (await arashCard.locator('.pc-note').innerText()).includes('یادداشت ویرایش‌شده'));

// 10. add child for Arash
await page.locator('.panel-actions-row .btn', { hasText: 'افزودن فرزند' }).click();
await page.waitForSelector('.editor-modal');
check('child editor title mentions parent', (await page.locator('#editor-title').innerText()).includes('آرش'));
await page.locator('#ed-name').fill('کودک آزمایشی');
await page.locator('.editor-modal button[type=submit]').click();
await wait(1500);
check('child added', (await cardCount()) === 23, `count=${await cardCount()}`);
check('child panel shows parents', (await page.locator('.rel-chip').count()) >= 2);
page.once('dialog', (d) => d.accept());
await page.locator('.panel-actions .btn.danger-ghost').click();
await wait(800);
check('child removed', (await cardCount()) === 22, `count=${await cardCount()}`);
if (await page.locator('.detail-panel.is-open').count()) await page.locator('.panel-close').click();
await wait(300);

// 11. export JSON + GEDCOM
await page.locator('.menu-wrap .btn').click();
const [dlJson] = await Promise.all([page.waitForEvent('download'), page.locator('.menu-item', { hasText: 'خروجی JSON' }).click()]);
const jsonPath = path.join(OUT, 'export-family.json');
await dlJson.saveAs(jsonPath);
const exported = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
check('JSON export contains 22 people', exported.people?.length === 22, `n=${exported.people?.length}`);
check('JSON export contains edited note', exported.people.some((p) => p.note?.includes('یادداشت ویرایش‌شده')));
await page.locator('.menu-wrap .btn').click();
const [dlGed] = await Promise.all([page.waitForEvent('download'), page.locator('.menu-item', { hasText: 'خروجی GEDCOM' }).click()]);
const gedPath = path.join(OUT, 'export-family.ged');
await dlGed.saveAs(gedPath);
const ged = fs.readFileSync(gedPath, 'utf8');
check('GEDCOM export valid', ged.startsWith('0 HEAD') && ged.includes('0 TRLR') && (ged.match(/ INDI/g) || []).length === 22 && (ged.match(/ FAM/g) || []).length >= 8, `indi=${(ged.match(/ INDI/g) || []).length} fam=${(ged.match(/ FAM/g) || []).length}`);

// 12. import GEDCOM back (round trip)
await page.locator('.topbar input[type=file]').setInputFiles(gedPath);
await wait(2500);
check('GEDCOM import restores 22 people', (await cardCount()) === 22, `count=${await cardCount()}`);
check('GEDCOM import keeps names', (await page.locator('.person-card', { hasText: 'آرش نَسَبی' }).count()) === 1);

// 13. keyboard shortcuts
await page.keyboard.press('3');
await wait(1800);
check('keyboard 3 switches to clan galaxy', (await page.locator('.theme-btn.is-active .theme-lbl').innerText()).includes('کهکشان'));
await page.keyboard.press('1');
await wait(1800);
check('keyboard 1 switches to vertical tree', (await page.locator('.theme-btn.is-active .theme-lbl').innerText()).includes('درخت'));

// 14. legacy views are archived: only three enabled views remain
check('archived views hidden from dock (3 active views)', (await page.locator('.theme-btn').count()) === 3, `n=${await page.locator('.theme-btn').count()}`);

// 15. info modal
await page.locator('.top-actions .btn.icon-only').click();
await page.waitForSelector('.info-modal');
await page.locator('.info-tabs button', { hasText: 'تحقیق و معماری' }).click();
check('info modal shows stack table', (await page.locator('.stack-table tbody tr').count()) === 6);
await page.screenshot({ path: path.join(OUT, 'e2e-info.png') });
await page.keyboard.press('Escape');
await wait(400);
check('info modal closes', (await page.locator('.info-modal').count()) === 0);

console.log(results.join('\n'));
console.log('\nERRORS: ' + (errors.length ? '\n' + errors.slice(0, 8).join('\n') : 'none'));
console.log(`\nSUMMARY: ${results.filter((r) => r.startsWith('PASS')).length} passed, ${results.filter((r) => r.startsWith('FAIL')).length} failed`);
await browser.close();
