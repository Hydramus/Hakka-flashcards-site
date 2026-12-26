import { test, expect, openApp, reveal } from '../fixtures';

test('first visit: welcome dialog recommends Core vocabulary, then a card appears', async ({ page }) => {
  await page.goto('/');
  const welcome = page.locator('#welcome-modal');
  await expect(welcome).toHaveAttribute('aria-hidden', 'false');
  const core = page.locator('#welcome-grid .set-card.recommended');
  await expect(core).toContainText('Core vocabulary');
  await expect(core).toContainText('Start here');
  await core.click();
  await expect(welcome).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('#set-picker-name')).toHaveText('Core vocabulary');
  await expect(page.locator('#flash-front .hanzi')).toBeVisible();
});

test('reveal shows the meaning, audio button and when each rating brings the word back', async ({ page }) => {
  await openApp(page);
  await reveal(page);
  await expect(page.locator('#flash-front .meaning')).toContainText('English');
  await expect(page.locator('#play-tts')).toBeVisible();
  await expect(page.locator('.rate-when')).toHaveText(['in 10 mins', 'in 12 hours', 'in 1 day', 'in 4 days']);
});

test('rating updates learned count, score and moves to the next word', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#set-learned')).toHaveText('0');
  await reveal(page);
  await page.click('#btn-good');
  await expect(page.locator('#rate-row')).toBeHidden();
  await expect(page.locator('#set-learned')).toHaveText('1');
  await expect(page.locator('#streak-session')).toHaveText('1');
  await reveal(page);
  await page.click('#btn-again');
  await expect(page.locator('#streak-session')).toHaveText('1'); // Forgot doesn't score
});

test('Skip moves on without rating', async ({ page }) => {
  await openApp(page);
  const first = await page.locator('#flash-front .hanzi').textContent();
  await page.click('#flash-next');
  await expect(page.locator('#flash-front .hanzi')).not.toHaveText(first!);
  await expect(page.locator('#set-learned')).toHaveText('0');
});

test('a Forgot word comes back after 10 minutes in the same session', async ({ page }) => {
  await page.clock.install();
  await openApp(page);
  await reveal(page);
  const forgotten = await page.locator('#flash-front .hanzi').textContent();
  await page.click('#btn-again');
  await expect(page.locator('#flash-front .hanzi')).not.toHaveText(forgotten!);
  await page.clock.fastForward('11:00');
  await reveal(page);
  await page.click('#btn-good');
  await expect(page.locator('#flash-front .hanzi')).toHaveText(forgotten!);
});

test('the queue keeps its order, so audio fetched ahead is used', async ({ page }) => {
  const clips = new Set<string>();
  page.on('request', r => { if (/\/audio\/\w+\.mp3|pythonanywhere/.test(r.url())) clips.add(r.url()); });
  await openApp(page);
  for (let i = 0; i < 10; i++) { await reveal(page); await page.click('#btn-good'); }
  await page.waitForTimeout(300);
  expect(clips.size).toBeLessThanOrEqual(14); // the 10 rated and the next 4
});

test.describe('keyboard', () => {
  test.skip(({ isMobile }) => isMobile, 'keyboard shortcuts are for desktop');

  test('Space reveals, 1-4 rate, S skips', async ({ page }) => {
    await openApp(page);
    await page.keyboard.press('Space');
    await expect(page.locator('#rate-row')).toBeVisible();
    await page.keyboard.press('3');
    await expect(page.locator('#rate-row')).toBeHidden();
    await expect(page.locator('#set-learned')).toHaveText('1');
    const before = await page.locator('#flash-front .hanzi').textContent();
    await page.keyboard.press('s');
    await expect(page.locator('#flash-front .hanzi')).not.toHaveText(before!);
  });

  test('Enter on a keyboard-focused button does that button, not the shortcut', async ({ page }) => {
    await openApp(page);
    // Tab there like a keyboard user (focus() from a script doesn't count as keyboard focus).
    for (let i = 0; i < 15 && !(await page.locator('#help-btn').evaluate(el => el === document.activeElement)); i++) {
      await page.keyboard.press('Tab');
    }
    await expect(page.locator('#help-btn')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('#help-modal')).toHaveAttribute('aria-hidden', 'false');
    await expect(page.locator('#rate-row')).toBeHidden();
  });

  test('Space still reveals after clicking a tab with the mouse', async ({ page }) => {
    await openApp(page);
    await page.click('#tab-mc');
    await page.click('#tab-flash');
    await page.keyboard.press('Space');
    await expect(page.locator('#rate-row')).toBeVisible();
  });

  test('shortcuts are off while a dialog is open', async ({ page }) => {
    await openApp(page);
    await page.click('#settings-btn');
    await page.keyboard.press('3');
    await page.keyboard.press('Escape');
    await expect(page.locator('#set-learned')).toHaveText('0');
    await expect(page.locator('#rate-row')).toBeHidden();
  });
});
