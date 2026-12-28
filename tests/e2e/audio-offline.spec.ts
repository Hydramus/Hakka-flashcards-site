import { test, expect, openApp, reveal } from '../fixtures';

test('play button turns "loading" while the clip downloads, then "playing"', async ({ page }) => {
  // Hold every clip download until the test has seen "loading". (The app fetches the
  // next words' clips in advance, so a fixed delay can finish before the reveal.)
  let release!: () => void;
  const held = new Promise<void>(r => { release = r; });
  await page.route(/\/audio\/[0-9a-f]{8}\.mp3$/, async route => { await held; await route.continue(); });
  await openApp(page);
  await reveal(page); // auto-plays
  const play = page.locator('#play-tts');
  await expect(play).toHaveAttribute('data-state', 'loading');
  release();
  await expect(play).toHaveAttribute('data-state', 'playing', { timeout: 10_000 });
});

test('play button shows an error state when no audio can be fetched', async ({ page, allow }) => {
  allow(/http 404: .*\/audio\/[0-9a-f]{8}\.mp3/);
  allow(/Failed to load resource: the server responded with a status of (404|503)/);
  await page.route(/\/audio\/[0-9a-f]{8}\.mp3$/, route => route.fulfill({ status: 404, body: '' }));
  await page.route(/pythonanywhere\.com/i, route => route.fulfill({ status: 503, body: '' }));
  await openApp(page);
  await reveal(page);
  await expect(page.locator('#play-tts')).toHaveAttribute('data-state', 'error');
});

test.describe('offline', () => {
  test.use({ serviceWorkers: 'allow' });
  test.skip(({ isMobile }) => isMobile, 'one run is enough; it downloads every clip');
  // Saving 2,644 clips takes seconds locally and a few minutes over a real connection.
  const SAVE_MS = process.env.BASE_URL ? 420_000 : 100_000;
  test.setTimeout(SAVE_MS + 30_000);

  test('after one visit, the site and its saved audio work without internet', async ({ page, context, allow }) => {
    allow(/ERR_INTERNET_DISCONNECTED/);
    await openApp(page);
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.reload();
    expect(await page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

    await page.click('#settings-btn');
    await expect(page.locator('#offline-setting')).toBeVisible();
    await page.click('#offline-btn');
    await expect(page.locator('#offline-status')).toContainText('Audio works offline', { timeout: SAVE_MS });
    await page.keyboard.press('Escape');

    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('#flash-front .hanzi')).toBeVisible();
    await expect(page.locator('#set-total')).toHaveText('2,185');
    await reveal(page);
    await expect(page.locator('#play-tts')).toHaveAttribute('data-state', 'playing', { timeout: 10_000 });

    // Any other address on the site (an old bookmark to /index.html, say) also opens offline.
    await page.goto('/index.html');
    await expect(page.locator('#flash-front .hanzi')).toBeVisible();
  });
});
