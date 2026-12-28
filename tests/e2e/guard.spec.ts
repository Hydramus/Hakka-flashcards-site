// Proves the safety nets in fixtures.ts work: each test here breaks something on
// purpose and is marked test.fail(), so it passes only if the guard catches it.
import { test, openApp } from '../fixtures';

test.fail('guard catches focus left inside a hidden dialog (the aria-hidden bug)', async ({ page }) => {
  await openApp(page);
  await page.click('#settings-btn');
  await page.focus('#settings-modal .modal-close');
  // What the old closeModal did: hide the dialog while its button kept focus.
  await page.evaluate(() => document.getElementById('settings-modal')!.setAttribute('aria-hidden', 'true'));
  await page.waitForTimeout(100);
});

test.fail('guard catches an uncaught script error', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => setTimeout(() => { throw new Error('boom'); }, 0));
  await page.waitForTimeout(100);
});

test.fail('guard catches a console warning', async ({ page }) => {
  await openApp(page);
  await page.evaluate(() => console.warn('something odd'));
});
