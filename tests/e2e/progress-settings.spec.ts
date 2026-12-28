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
