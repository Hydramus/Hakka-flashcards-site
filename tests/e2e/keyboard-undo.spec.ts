// Undoing a rating, the answer sound setting, "I don't know", and using it all by keyboard.
import { test, expect, openApp, reveal } from '../fixtures';
import type { Page } from '@playwright/test';

const cards = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('srs_cards_v3') || '{"cards":{}}').cards as Record<string, number[]>);
const log = (page: Page) => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('activity_v1') || '{}')));
const focused = (page: Page) => page.evaluate(() => document.activeElement?.id);
const played = async (page: Page) => {
  await page.addInitScript(() => {
    const w = window as unknown as { plays: number };
    w.plays = 0;
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { if (this.duration !== 0.05) w.plays++; return play.call(this); };
  });
};

test('a rating can be undone: the word, counts and progress go back', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('#flash-undo')).toBeHidden();
  const word = await page.locator('#flash-front .hanzi').textContent();
  const toStudy = await page.locator('#set-due').textContent();
  await reveal(page);
  await page.click('#btn-easy');
  await expect(page.locator('#set-learned')).toHaveText('1');
  await expect.poll(async () => Object.keys(await cards(page)).length).toBe(1);
  await page.locator('#flash-undo', { hasText: 'Undo “Easy”' }).click();

  await expect(page.locator('#flash-front .hanzi')).toHaveText(word!);
  await expect(page.locator('#rate-row')).toBeVisible(); // ready to rate again
  await expect(page.locator('#flash-undo')).toBeHidden();
  await expect(page.locator('#set-learned')).toHaveText('0');
  await expect(page.locator('#set-due')).toHaveText(toStudy!);
  await expect(page.locator('#streak-session')).toHaveText('0');
  await expect.poll(async () => Object.keys(await cards(page)).length).toBe(0);
  expect(await log(page)).toEqual([]);

  await page.click('#btn-again');
  await expect(page.locator('#flash-undo')).toContainText('Forgot');
  expect(await log(page)).toEqual([[1, 0, 1, 1]]);
});

test('undo is only offered for the last answer', async ({ page }) => {
  await openApp(page);
  await reveal(page);
  await page.click('#btn-good');
  await page.click('#tab-mc');
  await page.locator('#mc-options .btn').first().click();
  await page.click('#tab-flash');
  await expect(page.locator('#flash-front .hanzi')).toBeVisible();
  await expect(page.locator('#flash-undo')).toBeHidden();
});

test('typing: Enter with nothing typed is not a mistake; "I don\'t know" is', async ({ page }) => {
  await openApp(page);
  await page.click('#tab-typing');
  await page.press('#typing-input', 'Enter');
  await page.fill('#typing-input', '   ');
  await page.press('#typing-input', 'Enter');
  await expect(page.locator('#typing-feedback')).toContainText('Type your answer first');
  await expect(page.locator('#typing-question .result')).toHaveCount(0);
  expect(await log(page)).toEqual([]);

  await page.click('#typing-dont-know');
  await expect(page.locator('#typing-question .result')).toHaveText('Here’s the answer');
  await expect(page.locator('#typing-dont-know')).toBeHidden();
  await expect(page.locator('#typing-right')).toBeHidden();
  expect(await log(page)).toEqual([[1, 0, 1, 1]]);
  await page.click('#typing-next');
  await expect(page.locator('#typing-dont-know')).toBeVisible();
});

test('typing the pronunciation: neither the spelling nor tone colours are shown until you answer', async ({ page }) => {
  await openApp(page);
  await page.click('#tab-typing');
  const q = page.locator('#typing-question');
  await expect(q.locator('.pron')).toBeVisible();
  await page.selectOption('#typing-mode', 'pron');
  await expect(q.locator('.hanzi')).toBeVisible();
  await expect(q.locator('.pron')).toHaveCount(0);
  await expect(q.locator('.hanzi span')).toHaveCount(0);
  await page.click('#typing-dont-know');
  await expect(q.locator('.pron')).toBeVisible();
  await page.click('#typing-next');
  await expect(q.locator('.pron')).toHaveCount(0);
});

test('the sound that plays with answers can be turned off, and stays off', async ({ page }) => {
  await played(page);
  const plays = () => page.evaluate(() => (window as unknown as { plays: number }).plays);
  await openApp(page);
  await page.click('#settings-btn');
  await expect(page.locator('#sound-toggle')).toHaveAttribute('aria-checked', 'true');
  await page.click('#sound-toggle');
  await page.keyboard.press('Escape');
  await page.reload();
  await page.click('h1'); // the silent unlock clip plays on the first tap
  const before = await plays();
  await reveal(page);
  await page.waitForTimeout(400);
  expect(await plays()).toBe(before);
  await page.click('#play-tts');
  await expect.poll(plays).toBe(before + 1);
});

test('quiz: the play button works while a revealed flashcard waits in the other tab', async ({ page }) => {
  await played(page);
  await openApp(page);
  await reveal(page);
  await page.click('#tab-mc');
  await page.locator('#mc-options .btn').first().click();
  const play = page.locator('#mc-question .play-btn');
  await expect(play).toHaveAttribute('data-state', /loading|playing/);
  await expect(play).not.toHaveAttribute('data-state', /./, { timeout: 10_000 });
  await play.click();
  await expect(play).toHaveAttribute('data-state', /loading|playing/);
});

test.describe('keyboard', () => {
  test.skip(({ isMobile }) => isMobile, 'keyboard');

  test('flashcards: focus stays on the card, U undoes', async ({ page }) => {
    await openApp(page);
    await page.focus('#btn-show');
    await page.keyboard.press('Enter');
    expect(await focused(page)).toBe('flash-front');
    await expect(page.locator('#announce')).toContainText('Answer: ');
    await page.focus('#btn-good');
    await page.keyboard.press('Enter');
    expect(await focused(page)).toBe('flash-front');
    await expect(page.locator('#announce')).toContainText('Next word: ');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    expect(await focused(page)).toBe('btn-show'); // the "i", then Show answer
    await page.keyboard.press('u');
    await expect(page.locator('#rate-row')).toBeVisible();
    await page.keyboard.press('Control+s'); // the browser's own shortcut, not Skip
    await expect(page.locator('#rate-row')).toBeVisible();
  });

  test('quiz: 1-4 pick an answer, Space goes on', async ({ page }) => {
    await openApp(page);
    await page.click('#tab-mc');
    for (const [key, next] of [['2', 'Space'], ['4', 'Enter'], ['1', 'Space']]) {
      await page.keyboard.press(key);
      await expect(page.locator('#mc-question .result')).toBeVisible();
      expect(await focused(page)).toBe('mc-next');
      await page.keyboard.press(key); // no effect once answered
      await page.keyboard.press(next);
      await expect(page.locator('#mc-options .btn')).toHaveCount(4);
      await expect(page.locator('#mc-question .result')).toHaveCount(0);
      expect(await focused(page)).toBe('mc-question');
    }
    expect((await log(page) as number[][])[0][0]).toBe(3);
  });

  test('dialogs keep Tab inside', async ({ page }) => {
    await openApp(page);
    await page.click('#settings-btn');
    for (let i = 0; i < 14; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement?.closest('.page'))).toBe(false);
    }
    await page.keyboard.press('Escape');
    expect(await focused(page)).toBe('settings-btn');
  });
});
