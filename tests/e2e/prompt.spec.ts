// Read / Both / Listen: how Flashcards and Quiz ask about a word.
import { test, expect, openApp, openPrompt } from '../fixtures';
import type { Page } from '@playwright/test';

// includeHidden: on phones the options are in the closed menu, but still hold the choice.
const choice = (page: Page, name: RegExp | string) => page.getByRole('radio', { name, exact: typeof name === 'string', includeHidden: true });
async function pick(page: Page, name: RegExp | string): Promise<void> {
  await openPrompt(page);
  await choice(page, name).check();
}
const front = (page: Page) => page.locator('#flash-front');

test('Read is the default: writing only, no sound until you check', async ({ page }) => {
  await openApp(page);
  await expect(choice(page, 'Read')).toBeChecked();
  await expect(front(page).locator('.hanzi')).toBeVisible();
  await expect(front(page).locator('.play-btn')).toHaveCount(0);
});

test('Both shows the writing and plays the word', async ({ page }) => {
  await openApp(page);
  await pick(page, /^Both/);
  await expect(front(page).locator('.hanzi')).toBeVisible();
  const play = front(page).locator('.play-front');
  await expect(play).toBeVisible();
  await expect(play).toHaveAttribute('data-state', /loading|playing/);
});

test('Listen hides the writing until you check, and the choice is remembered', async ({ page }) => {
  await openApp(page);
  await pick(page, 'Listen');
  await expect(front(page).locator('.hanzi')).toHaveCount(0);
  await expect(front(page).getByRole('button', { name: 'Play the word' })).toBeVisible();
  await expect(front(page)).toContainText('Listen, then check the answer.');

  await page.click('#btn-show');
  await expect(front(page).locator('.hanzi')).toBeVisible();
  await expect(page.locator('#rate-row')).toBeVisible();

  // Next word is asked the same way, and so is the next visit.
  await page.click('#btn-good');
  await expect(front(page).locator('.hanzi')).toHaveCount(0);
  await page.reload();
  await expect(choice(page, 'Listen')).toBeChecked();
  await expect(front(page).getByRole('button', { name: 'Play the word' })).toBeVisible();
});

test('phone: the options open from the card, close after a choice, an outside tap or Esc', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'always open on desktop');
  await openApp(page);
  const toggle = page.locator('#prompt-toggle'), menu = page.locator('#prompt-choice');
  await expect(toggle).toHaveText(/Read/);
  await expect(menu).toBeHidden();
  await toggle.click();
  await expect(menu).toBeVisible();
  await choice(page, 'Listen').check();
  await expect(menu).toBeHidden();
  await expect(toggle).toHaveText(/Listen/);
  await toggle.click();
  await page.click('h1');
  await expect(menu).toBeHidden();
  await toggle.click();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(toggle).toBeFocused();
});

test('the same choice applies to Quiz', async ({ page }) => {
  await openApp(page);
  await pick(page, 'Listen');
  await page.click('#tab-mc');
  await expect(choice(page, 'Listen')).toBeChecked();
  const q = page.locator('#mc-question');
  await expect(q.locator('.hanzi')).toHaveCount(0);
  await expect(q).toContainText('Which meaning did you hear?');
  await expect(page.locator('#mc-options .btn')).toHaveCount(4);
  await page.locator('#mc-options .btn').first().click();
  await expect(q.locator('.hanzi')).toBeVisible();

  // Switching back to Read before answering redraws the same question as writing.
  await page.click('#mc-next');
  await pick(page, 'Read');
  await expect(q.locator('.hanzi')).toBeVisible();
  await expect(page.locator('#mc-options .btn')).toHaveCount(4);
});

test('only shown on Flashcards and Quiz', async ({ page, isMobile }) => {
  await openApp(page);
  for (const [tab, visible] of [['#tab-mc', true], ['#tab-typing', false], ['#tab-stats', false], ['#tab-review', false], ['#tab-flash', true]] as const) {
    await page.click(tab);
    await expect(page.locator(isMobile ? '#prompt-toggle' : '#prompt-choice'), tab).toBeVisible({ visible });
  }
});

test('a word with no recording shows its writing in Listen mode', async ({ page }) => {
  // Pretend no clips exist.
  await page.route('**/audio/index.json', route => route.fulfill({ status: 200, contentType: 'application/json', body: '{"version":1,"clips":[]}' }));
  await openApp(page);
  await pick(page, 'Listen');
  await expect(front(page)).toContainText('No recording for this word yet');
  await expect(front(page).locator('.hanzi')).toBeVisible();
});

test.describe('keyboard', () => {
  test.skip(({ isMobile }) => isMobile, 'keyboard shortcuts are for desktop');

  test('arrow keys move between the options; P replays; Space still shows the answer', async ({ page }) => {
    await openApp(page);
    await choice(page, 'Read').focus();
    await page.keyboard.press('ArrowRight');
    await expect(choice(page, /^Both/)).toBeChecked();
    await page.keyboard.press('ArrowRight');
    await expect(choice(page, 'Listen')).toBeChecked();

    const play = front(page).locator('.play-front');
    await expect(play).toHaveAttribute('data-state', 'playing', { timeout: 10_000 });
    await expect(play).not.toHaveAttribute('data-state', 'playing', { timeout: 10_000 }); // clip ended
    await page.locator('body').click({ position: { x: 5, y: 5 } }); // focus off the radios
    await page.keyboard.press('p');
    await expect(play).toHaveAttribute('data-state', /loading|playing/);

    await page.keyboard.press('Space');
    await expect(page.locator('#rate-row')).toBeVisible();
  });

  test('after picking with the mouse, Space shows the answer (not the radio)', async ({ page }) => {
    await openApp(page);
    await choice(page, 'Listen').click({ force: true });
    await page.keyboard.press('Space');
    await expect(page.locator('#rate-row')).toBeVisible();
    await expect(choice(page, 'Listen')).toBeChecked();
  });
});
