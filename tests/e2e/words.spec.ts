import { test, expect, openApp, reveal } from '../fixtures';

test('switching sets updates the title, counts and cards', async ({ page }) => {
  await openApp(page);
  await page.click('#set-picker-btn');
  await page.locator('#set-picker-grid .set-card', { hasText: 'Four-character idioms' }).click();
  await expect(page.locator('#set-picker-name')).toHaveText('Four-character idioms');
  await expect(page.locator('#set-total')).toHaveText('181');
  await expect(page.locator('#flash-front .hanzi')).toBeVisible();
});

test('dictionary searches every set and hides the set bar', async ({ page }) => {
  await openApp(page);
  await page.click('#tab-stats');
  await expect(page.locator('#set-picker-row')).toBeHidden();
  await page.fill('#vocab-search', 'moon');
  await expect(page.locator('#vocab-list .word').first()).toContainText('月光');
  await page.fill('#vocab-search', 'zzzzqqq');
  await expect(page.locator('#vocab-list')).toContainText('No words match');
});

test('dictionary loads more rows as you scroll', async ({ page }) => {
  await openApp(page);
  await page.click('#tab-stats');
  const rows = page.locator('#vocab-list .word');
  await expect(rows).toHaveCount(60);
  await page.locator('#vocab-list .list-more').scrollIntoViewIfNeeded();
  await expect.poll(() => rows.count()).toBeGreaterThan(60);
});

test('my progress: filters and helpful empty messages', async ({ page }) => {
  await openApp(page);
  await page.click('#tab-review');
  await expect(page.locator('#rev-list')).toContainText('Nothing to review right now');
  await page.click('[data-filter="mistakes"]');
  await expect(page.locator('[data-filter="mistakes"]')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('#rev-list')).toContainText('No mistakes so far');

  await page.click('#tab-flash');
  await reveal(page);
  await page.click('#btn-again');
  await page.click('#tab-review');
  await expect(page.locator('#rev-mistake-count')).toHaveText('1');
  await expect(page.locator('#rev-list .word')).toHaveCount(1);
});
