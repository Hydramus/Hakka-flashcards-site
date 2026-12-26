import { test, expect, openApp } from '../fixtures';
import type { Page } from '@playwright/test';

const cards = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('srs_cards_v3') || '{"cards":{}}').cards as Record<string, number[]>);
const today = (page: Page) => page.evaluate(() => Object.values(JSON.parse(localStorage.getItem('activity_v1') || '{}'))[0] as number[]);

test('quiz: four choices, feedback, then the next word', async ({ page }) => {
  await openApp(page);
  await page.click('#tab-mc');
  await expect(page.locator('#tab-intro')).toHaveText('Pick the right meaning from four choices.');
  const options = page.locator('#mc-options .btn');
  await expect(options).toHaveCount(4);
  await options.first().click();
  await expect(page.locator('#mc-question .result')).toBeVisible();
  await expect(page.locator('#mc-question .meaning')).toBeVisible();
  const wrong = await page.locator('#mc-question .result.incorrect').count();
  if (wrong) await expect(page.locator('#mc-feedback')).toContainText('You picked');
  await page.click('#mc-next');
  await expect(options).toHaveCount(4);
  await expect(page.locator('#mc-question .result')).toHaveCount(0);
});

test('typing: answer modes change the hint; a wrong answer shows what you typed', async ({ page }) => {
  await openApp(page);
  await page.click('#tab-typing');
  const input = page.locator('#typing-input');
  await expect(input).toHaveAttribute('placeholder', 'Type the English meaning');
  await page.selectOption('#typing-mode', 'pron');
  await expect(input).toHaveAttribute('placeholder', /tone numbers/);
  await page.selectOption('#typing-mode', 'eng');
  await input.fill('definitely not it');
  await input.press('Enter');
  await expect(page.locator('#typing-question .result.incorrect')).toBeVisible();
  await expect(page.locator('#typing-feedback')).toHaveText('You typed “definitely not it”.');
  await expect(input).toBeDisabled();
  await page.click('#typing-next');
  await expect(input).toBeEnabled();
  await expect(input).toHaveValue('');
});

test('typing: "I was right" turns a miss into a right answer', async ({ page }) => {
  await openApp(page);
  await page.click('#tab-typing');
  await page.fill('#typing-input', 'a fair translation');
  await page.press('#typing-input', 'Enter');
  await expect(page.locator('#typing-question .result.incorrect')).toBeVisible();
  await page.click('#typing-right');
  await expect(page.locator('#typing-question .result.correct')).toHaveText('Marked as right');
  await expect(page.locator('#typing-right')).toBeHidden();
  await expect(page.locator('#set-learned')).toHaveText('1');
  await expect(page.locator('#streak-session')).toHaveText('1');
  await expect.poll(async () => Object.values(await cards(page))[0]?.slice(6, 9)).toEqual([1, 1, null]); // seen once, right once
  expect(await today(page)).toEqual([1, 1, 0, 1]);
});

test('typing: changing "Answer in" applies to the word on screen', async ({ page }) => {
  await openApp(page);
  await page.click('#tab-typing');
  await page.selectOption('#typing-mode', 'pron');
  const hanzi = (await page.locator('#typing-question .hanzi').textContent())!;
  const pron = await page.evaluate(async h => {
    const rows = (await (await fetch('Hakka%20Dictionary/Hakka%20Vocabulary.csv')).text()).split(/\r?\n/);
    return rows.filter(r => r.split(',').includes(h)).map(r => r.match(/[a-z]+[1-6](?: [a-z]+[1-6]?)*/)?.[0]).filter(Boolean);
  }, hanzi);
  test.skip(pron.length !== 1, 'the random word has a quoted or ambiguous row');
  await page.fill('#typing-input', pron[0]!);
  await page.press('#typing-input', 'Enter');
  await expect(page.locator('#typing-question .result.correct')).toBeVisible();
});

test('the next step is on screen after answering, without scrolling', async ({ page }) => {
  await page.setViewportSize({ width: page.viewportSize()!.width, height: 667 });
  for (const setId of ['core', 'idiom-5']) {
    await openApp(page, { setId });
    await page.evaluate(id => localStorage.setItem('active_set_v1', id), setId);
    await page.reload();
    await page.click('#btn-show');
    await expect(page.locator('#btn-good')).toBeInViewport({ ratio: 1 });
    await page.click('#tab-mc');
    await page.locator('#mc-options .btn').first().click();
    await expect(page.locator('#mc-next')).toBeInViewport({ ratio: 1 });
    await page.click('#tab-typing');
    await page.fill('#typing-input', 'x');
    await page.press('#typing-input', 'Enter');
    await expect(page.locator('#typing-next')).toBeInViewport({ ratio: 1 });
  }
});
