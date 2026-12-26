// Words arrive in two steps: the chosen set, then the rest. Neither slow nor failed
// lists may look like a finished set, or cost anyone their progress.
import { test, expect, openApp, reveal } from '../fixtures';
import type { Page } from '@playwright/test';

const isList = (u: URL) => u.pathname.endsWith('.csv');
const isCore = (u: URL) => decodeURIComponent(u.pathname).endsWith('/Hakka Vocabulary.csv');
const isOther = (u: URL) => isList(u) && !isCore(u);
const start = async (page: Page, setId = 'core') => {
  await page.addInitScript(id => localStorage.setItem('active_set_v1', id), setId);
  await page.goto('/');
};

test('says the words are loading, then shows the chosen set without waiting for the others', async ({ page }) => {
  let releaseCore = () => {}, releaseOthers = () => {};
  const core = new Promise<void>(r => { releaseCore = r; }), others = new Promise<void>(r => { releaseOthers = r; });
  await page.route(isCore, async r => { await core; await r.continue(); });
  await page.route(isOther, async r => { await others; await r.continue(); });
  await start(page);
  await expect(page.locator('.words-loading')).toBeVisible();
  await expect(page.locator('#btn-show')).toBeHidden();
  await expect(page.locator('#flash-empty')).toBeHidden();
  releaseCore();
  await reveal(page);
  await page.click('#btn-good');

  // A set that hasn't arrived yet says so, then appears by itself.
  await page.click('#set-picker-btn');
  await expect(page.locator('#set-picker-grid [data-count="idiom-4"]')).toHaveText('… words');
  await page.locator('#set-picker-grid .set-card', { hasText: 'Four-character idioms' }).click();
  await expect(page.locator('.words-loading')).toBeVisible();
  releaseOthers();
  await expect(page.locator('#flash-front .hanzi')).toBeVisible();
  await expect(page.locator('#set-total')).toHaveText('181');
});

test('answers given, and progress in lists still loading, are all saved', async ({ page }) => {
  await openApp(page, { setId: 'idiom-4' });
  await reveal(page);
  await page.click('#btn-good');
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('srs_cards_v3') || '{"cards":{}}'));
  await expect.poll(async () => Object.keys((await saved()).cards).length).toBe(1);
  // Also a word that's in no list, kept with its own text.
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('srs_cards_v3')!);
    s.cards['測試|cet5 si4'] = [Date.now() + 9e8, 1, 2.5, 1, 1, 1, 1, 1, null, 1];
    s.extra = { '測試|cet5 si4': { c: '測試', p: 'cet5 si4', e: 'Test' } };
    localStorage.setItem('srs_cards_v3', JSON.stringify(s));
    localStorage.setItem('active_set_v1', 'core');
  });

  let release = () => {};
  const others = new Promise<void>(r => { release = r; });
  await page.route(isOther, async r => { await others; await r.continue(); });
  await page.reload();
  await reveal(page);
  await page.click('#btn-good');
  await expect.poll(async () => Object.keys((await saved()).cards).length).toBe(3);
  expect((await saved()).extra['測試|cet5 si4'].e).toBe('Test');

  release();
  await page.click('#tab-stats');
  await page.fill('#vocab-search', '測試');
  await expect(page.locator('#vocab-list .word').first()).toContainText('Test');
  await page.click('#tab-review');
  await expect(page.locator('#stat-learned')).toHaveText('3');
});

test('words that fail to load: says so, and Try again brings them back', async ({ page, allow }) => {
  allow(/503/);
  await page.route(isList, r => r.fulfill({ status: 503, body: '' }));
  await start(page);
  await expect(page.locator('.words-failed')).toBeVisible();
  await expect(page.locator('.words-failed')).toContainText("Couldn't load the words");
  await expect(page.locator('#flash-empty')).toBeHidden();
  await expect(page.locator('#btn-show')).toBeHidden();
  await page.unroute(isList);
  await page.locator('.words-failed .words-retry').click();
  await expect(page.locator('.words-failed')).toBeHidden();
  await reveal(page);
});

test('dictionary: mentions lists that are missing', async ({ page, allow }) => {
  allow(/503/);
  await page.route(isOther, r => r.fulfill({ status: 503, body: '' }));
  await openApp(page);
  await page.click('#tab-stats');
  await expect(page.locator('.words-partial')).toBeVisible();
  await page.unroute(isOther);
  await page.locator('.words-partial .words-retry').click();
  await expect(page.locator('.words-partial')).toBeHidden();
});
