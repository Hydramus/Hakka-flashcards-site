// Automated accessibility checks (axe, WCAG 2.1 A/AA) on every screen, light and dark.
import { test, openApp, openPrompt, reveal, expectAccessible } from '../fixtures';
import type { Page } from '@playwright/test';

const SCREENS: Array<[string, (page: Page) => Promise<void>]> = [
  ['flashcard front', async () => {}],
  ['flashcard answer', async page => { await reveal(page); }],
  ['quiz answered', async page => { await page.click('#tab-mc'); await page.locator('#mc-options .btn').first().click(); }],
  ['typing', async page => { await page.click('#tab-typing'); }],
  ['dictionary', async page => { await page.click('#tab-stats'); }],
  ['my progress', async page => { await page.click('#tab-review'); }],
  ['help', async page => { await page.click('#help-btn'); }],
  ['settings', async page => { await page.click('#settings-btn'); }],
  ['set picker', async page => { await page.click('#set-picker-btn'); }],
  ['tone tip', async page => { await page.click('#flash-front .info'); }],
  ['listen mode', async page => { await openPrompt(page); await page.getByRole('radio', { name: 'Listen', exact: true }).check(); }],
  ['prompt menu', async page => { await openPrompt(page); }],
  ['typing, missed', async page => { await page.click('#tab-typing'); await page.fill('#typing-input', 'x'); await page.press('#typing-input', 'Enter'); }],
  ['quiz, both', async page => { await openPrompt(page); await page.getByRole('radio', { name: /^Both/ }).check(); await page.click('#tab-mc'); }],
  ['report dialog', async page => { await reveal(page); await page.click('.report-btn'); await page.getByLabel('The audio sounds wrong').check(); }],
];

for (const scheme of ['light', 'dark'] as const) {
  test.describe(`${scheme} mode`, () => {
    test.use({ colorScheme: scheme });

    test('welcome dialog', async ({ page }) => {
      await page.goto('/');
      await page.locator('#welcome-modal[aria-hidden="false"]').waitFor();
      await expectAccessible(page, `welcome (${scheme})`);
    });

    for (const [name, go] of SCREENS) {
      test(name, async ({ page }) => {
        // The live site hides the report button until Turnstile is set up.
        test.skip(name === 'report dialog' && !!process.env.BASE_URL, 'report button is hidden on the live site');
        await openApp(page);
        await go(page);
        await page.waitForTimeout(350); // let entrance animations finish before checking contrast
        await expectAccessible(page, `${name} (${scheme})`);
      });
    }
  });
}
