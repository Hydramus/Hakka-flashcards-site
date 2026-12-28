import { test, expect, openApp, reveal } from '../fixtures';
import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const dayKeyAgo = (n: number) => {
  const d = new Date(); d.setDate(d.getDate() - n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

test('last 7 days: streak, accuracy and a bar per day', async ({ page }) => {
  await openApp(page, { storage: { activity_v1: JSON.stringify({ [dayKeyAgo(1)]: [10, 8, 2, 4], [dayKeyAgo(2)]: [20, 15, 5, 6] }) } });
  await reveal(page);
  await page.click('#btn-good');
  await page.click('#tab-review');
  await expect(page.locator('#stat-streak')).toHaveText('3');
  await expect(page.locator('#stat-accuracy')).toHaveText(`${Math.round((8 + 15 + 1) / 31 * 100)}%`);
  await expect(page.locator('#week-chart .bar-slot')).toHaveCount(7);
  await expect(page.locator('#week-chart .today .bar-day')).toHaveText('Today');
  await expect(page.locator('#week-note')).toContainText('31 answers');
});

test('backup downloads progress and history; restore brings them back', async ({ page, browser }) => {
  await openApp(page);
  await reveal(page);
  await page.click('#btn-good');
  await page.click('#settings-btn');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export-json')]);
  const file = await download.path();
  const data = JSON.parse(readFileSync(file!, 'utf8'));
  expect(data.version).toBe(3);
  expect(Object.keys(data.cards)).toHaveLength(1);
  expect(Object.values(data.activity)[0]).toEqual([1, 1, 0, 1]);

  // Restore into a brand-new browser profile.
  const fresh = await browser.newPage();
  await fresh.addInitScript(() => localStorage.setItem('active_set_v1', 'core'));
  await fresh.goto('/');
  await fresh.click('#settings-btn');
  await expect(fresh.locator('#import-json')).toBeDisabled();
  await fresh.setInputFiles('#import-json-file', file!);
  await expect(fresh.locator('#import-file-name')).not.toHaveText('Choose backup file');
  fresh.on('dialog', d => { expect(d.message()).toBe('Progress restored.'); void d.accept(); });
  await fresh.click('#import-json');
  await expect(fresh.locator('#set-learned')).toHaveText('1');
  await fresh.close();
});

// A word list can fail to load for one visit (bad connection, host error).
const CORE_LIST = (u: URL) => decodeURIComponent(u.pathname).endsWith('/Hakka Vocabulary.csv');
const savedCards = (page: Page) => page.evaluate(() =>
  Object.keys(JSON.parse(localStorage.getItem('srs_cards_v3') || '{"cards":{}}').cards).length);

test('progress survives a visit where its word list fails to load', async ({ page, allow }) => {
  allow(/503/);
  await openApp(page);
  await reveal(page);
  await page.click('#btn-good');
  await expect.poll(() => savedCards(page)).toBe(1);

  await page.route(CORE_LIST, r => r.fulfill({ status: 503, body: '' }));
  await page.evaluate(() => localStorage.setItem('active_set_v1', 'idiom-4'));
  await page.reload();
  await reveal(page);
  await page.click('#btn-good');
  await expect.poll(() => savedCards(page)).toBe(2);

  await page.unroute(CORE_LIST);
  await page.evaluate(() => localStorage.setItem('active_set_v1', 'core'));
  await page.reload();
  await expect(page.locator('#set-learned')).toHaveText('1');
});

test('restoring a backup keeps progress for a word list that failed to load', async ({ page, allow }) => {
  allow(/503/);
  await openApp(page);
  await reveal(page);
  await page.click('#btn-good');
  await expect.poll(() => savedCards(page)).toBe(1); // no save left pending to undo the clearing below
  await page.click('#settings-btn');
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export-json')]);
  const file = await download.path();

  await page.route(CORE_LIST, r => r.fulfill({ status: 503, body: '' }));
  await page.evaluate(() => { localStorage.removeItem('srs_cards_v3'); localStorage.setItem('active_set_v1', 'idiom-4'); });
  await page.reload();
  await expect(page.locator('#flash-front .hanzi')).toBeVisible();
  expect(await savedCards(page)).toBe(0);
  await page.click('#settings-btn');
  await page.setInputFiles('#import-json-file', file!);
  page.on('dialog', d => { void d.accept(); });
  await page.click('#import-json');
  await expect.poll(() => savedCards(page)).toBe(1);
});

test('restoring a file that is not a backup explains what went wrong', async ({ page }) => {
  await openApp(page);
  await page.click('#settings-btn');
  await page.setInputFiles('#import-json-file', { name: 'notes.json', mimeType: 'application/json', buffer: Buffer.from('not json') });
  const msg = new Promise<string>(resolve => page.once('dialog', d => { resolve(d.message()); void d.accept(); }));
  await page.click('#import-json');
  expect(await msg).toContain("isn't a progress backup");
});

const SUN = '日頭|ngit5 teu2';
/** One saved word: due now, last studied `daysAgo`, seen `seen` times. */
const row = (seen: number, daysAgo: number, wrong: unknown = 1) => {
  const last = Date.now() - daysAgo * 86400000;
  return [Date.now() - 1000, 0, 2.5, 0.01, last, last, seen, 1, wrong, 1];
};
const progress = (...entries: Array<[string, unknown]>) => JSON.stringify({ version: 3, cards: Object.fromEntries(entries) });
async function restore(page: Page, json: string): Promise<string> {
  await page.click('#settings-btn');
  await page.setInputFiles('#import-json-file', { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(json) });
  const msg = new Promise<string>(resolve => page.once('dialog', d => { resolve(d.message()); void d.accept(); }));
  await page.click('#import-json');
  return msg;
}
const seenCounts = (page: Page) => page.evaluate(() => Object.fromEntries(
  Object.entries(JSON.parse(localStorage.getItem('srs_cards_v3') || '{"cards":{}}').cards as Record<string, number[]>).map(([k, a]) => [k, a[6]])));

test('restoring an old backup keeps newer progress and still adds what is missing', async ({ page }) => {
  await openApp(page, { storage: { srs_cards_v3: progress([SUN, row(20, 0)], ['月光|ngiet6 gong1', row(3, 40)]) } });
  const msg = await restore(page, progress([SUN, row(2, 30)], ['月光|ngiet6 gong1', row(5, 30)], ['星|sin1', row(4, 30)]));
  expect(msg).toContain('1 word has newer progress');
  expect(await seenCounts(page)).toEqual({ [SUN]: 20, '月光|ngiet6 gong1': 5, '星|sin1': 4 });
});

test('markup in a tampered backup never reaches the page', async ({ page }) => {
  await openApp(page);
  await restore(page, progress([SUN, row(1, 0, '<img src=x onerror="window.pwned=1">')]));
  await page.keyboard.press('Escape');
  await page.click('#tab-review');
  await expect(page.locator('#rev-list .word')).toHaveCount(1);
  await expect(page.locator('#rev-list .word-score')).toContainText('0 wrong');
  await expect(page.locator('#rev-list img')).toHaveCount(0);
});

test('injected code is blocked even on a host that ignores _headers', async ({ page, allow }) => {
  allow(/Content Security Policy|CSP: blocked inline/);
  await page.route(u => u.pathname === '/', async r => {
    const res = await r.fetch();
    const { 'content-security-policy': _, ...headers } = res.headers();
    await r.fulfill({ response: res, headers });
  });
  await openApp(page);
  const ran = await page.evaluate(async () => {
    const div = document.createElement('div');
    div.innerHTML = '<img src="data:," onerror="window.pwned=1">';
    document.body.append(div);
    await new Promise(r => setTimeout(r, 300));
    return 'pwned' in window;
  });
  expect(ran).toBe(false);
});

test('two open tabs keep each other\'s progress', async ({ page }) => {
  await openApp(page);
  const other = await page.context().newPage();
  await other.goto('/');
  await expect(other.locator('#flash-front .hanzi')).toBeVisible({ timeout: 15_000 });
  const study = async (p: Page, times: number) => {
    await p.bringToFront();
    for (let i = 0; i < times; i++) { await reveal(p); await p.click('#btn-good'); }
  };
  await study(page, 3);
  await expect.poll(() => savedCards(page)).toBe(3);
  await expect(other.locator('#set-learned')).toHaveText('3'); // shows up there without a reload
  await study(other, 1);
  await expect.poll(() => savedCards(other)).toBe(4);
  await study(page, 1);
  await expect.poll(() => savedCards(page)).toBe(5);

  // Undoing a rating in one tab sticks: the other doesn't bring it back.
  await page.click('#flash-undo');
  await expect.poll(() => savedCards(page)).toBe(4);
  await study(other, 1);
  await expect.poll(() => savedCards(other)).toBe(5);

  const answers = await page.evaluate(() => (Object.values(JSON.parse(localStorage.getItem('activity_v1')!)) as number[][])[0][0]);
  expect(answers).toBe(5);
  await other.close();
});

test('dark mode: follows the system, and a choice in Settings sticks after reload', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await openApp(page);
  await page.click('#settings-btn');
  const toggle = page.locator('#theme-toggle');
  await expect(toggle).toHaveAttribute('aria-checked', 'true');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-checked', 'false');
  await expect(page.locator('html')).toHaveClass(/light/);
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/light/);
});
