import { test, expect, openApp } from '../fixtures';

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
