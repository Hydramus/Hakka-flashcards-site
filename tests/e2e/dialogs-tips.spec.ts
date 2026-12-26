import { test, expect, openApp } from '../fixtures';

const DIALOGS = [
  { opener: '#help-btn', dialog: '#help-modal' },
  { opener: '#settings-btn', dialog: '#settings-modal' },
  { opener: '#set-picker-btn', dialog: '#set-picker-modal' },
];

for (const { opener, dialog } of DIALOGS) {
  test(`${dialog}: closes with ×, backdrop and Esc, and focus goes back to ${opener}`, async ({ page }) => {
    await openApp(page);
    const d = page.locator(dialog);
    const focusedId = () => page.evaluate(() => document.activeElement?.id);

    await page.click(opener);
    await expect(d).toHaveAttribute('aria-hidden', 'false');
    await d.locator('.modal-close').click();
    await expect(d).toHaveAttribute('aria-hidden', 'true');
    expect(await focusedId()).toBe(opener.slice(1));

    await page.click(opener);
    await page.mouse.click(5, 5); // backdrop
    await expect(d).toHaveAttribute('aria-hidden', 'true');
    expect(await focusedId()).toBe(opener.slice(1));

    await page.click(opener);
    await page.keyboard.press('Escape');
    await expect(d).toHaveAttribute('aria-hidden', 'true');
    expect(await focusedId()).toBe(opener.slice(1));
  });
}

test('closed dialogs cannot be reached with Tab', async ({ page }) => {
  await openApp(page);
  for (const { dialog } of DIALOGS) expect(await page.locator(dialog).evaluate(el => (el as HTMLElement).inert)).toBe(true);
});

test('tips open on tap and close on an outside tap or Esc', async ({ page, isMobile }) => {
  await openApp(page);
  const bubble = page.locator('#tip-bubble');
  await page.click(isMobile ? '#score-chip' : '#set-picker-row .info'); // phones show just "N to study"
  await expect(bubble).toBeVisible();
  await expect(bubble).toContainText(isMobile ? 'Correct answers' : 'To study');
  await page.click('h1');
  await expect(bubble).toBeHidden();

  await page.click('#flash-front .info');
  await expect(bubble).toContainText('Tones 5 and 6');
  await page.keyboard.press('Escape');
  await expect(bubble).toBeHidden();
});

test('tips also open on hover with a mouse', async ({ page, isMobile }) => {
  test.skip(isMobile, 'no hover on touch screens');
  await openApp(page);
  await page.hover('#score-chip');
  await expect(page.locator('#tip-bubble')).toContainText('Correct answers');
  await page.mouse.move(5, 400);
  await expect(page.locator('#tip-bubble')).toBeHidden();
});
