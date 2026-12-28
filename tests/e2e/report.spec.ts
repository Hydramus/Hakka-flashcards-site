// "Report a problem with this word": the dialog, what it sends, and its error messages.
// /api/report is faked here; tests/unit/report-function.spec.ts covers the Function.
import { test, expect, openApp, reveal } from '../fixtures';
import type { Page, Request } from '@playwright/test';

test.skip(!!process.env.BASE_URL, 'the live site hides the button until Turnstile is set up; check it by hand');

async function openReport(page: Page) {
  await openApp(page);
  await reveal(page);
  await page.getByRole('button', { name: 'Report a problem with this word' }).click();
  await expect(page.locator('#report-modal')).toHaveAttribute('aria-hidden', 'false');
}

test('sends the word and the ticked problems, with nothing about the person', async ({ page }) => {
  let sent: Request | null = null;
  await page.route('**/api/report', route => { sent = route.request(); return route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }); });
  await openReport(page);

  const chars = await page.locator('#flash-front .hanzi').textContent();
  await expect(page.locator('#report-word')).toContainText(chars!);
  const send = page.getByRole('button', { name: 'Send report' });
  await expect(send).toBeDisabled();

  await page.getByLabel('The audio sounds wrong').check();
  await page.getByLabel('A meaning is wrong or missing').check();
  await expect(send).toBeEnabled();
  await page.getByLabel('Anything else? (optional)').fill('The second syllable sounds like tone 3.');
  await send.click();

  await expect(page.locator('#report-status')).toContainText('Thank you');
  await expect(page.getByRole('button', { name: 'Sent' })).toBeDisabled();
  const body = sent!.postDataJSON();
  expect(body.word.chars).toBe(chars);
  expect(body.word.pron).toBeTruthy();
  expect(body.problems).toEqual(['audio-wrong', 'meaning']);
  expect(body.comment).toBe('The second syllable sounds like tone 3.');
  expect(body.token).toBe('test-token');
  expect(Object.keys(body).sort()).toEqual(['comment', 'problems', 'token', 'word']);

  // Closing returns to the button; opening it again starts a fresh form.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Report a problem with this word' })).toBeFocused();
  await page.getByRole('button', { name: 'Report a problem with this word' }).click();
  await expect(page.getByLabel('The audio sounds wrong')).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Send report' })).toBeDisabled();
});

test('says so when reporting is not switched on yet', async ({ page, allow }) => {
  allow(/http 503: .*\/api\/report/);
  allow(/Failed to load resource: the server responded with a status of 503/);
  await openReport(page);
  await page.getByLabel("The audio doesn't play").check();
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.locator('#report-status')).toContainText("isn't switched on yet");
  await expect(page.getByRole('button', { name: 'Send report' })).toBeEnabled();
});

test('explains a failed send and lets you try again', async ({ page, allow }) => {
  allow(/requestfailed: .*\/api\/report/);
  allow(/Failed to load resource: net::ERR_FAILED/);
  let calls = 0;
  await page.route('**/api/report', route => (++calls === 1
    ? route.abort('failed')
    : route.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' })));
  await openReport(page);
  await page.getByLabel('The characters look wrong').check();
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.locator('#report-status')).toContainText("Couldn't send the report");
  await page.getByRole('button', { name: 'Send report' }).click();
  await expect(page.locator('#report-status')).toContainText('Thank you');
  expect(calls).toBe(2);
});

test('the button is on quiz and typing answers too', async ({ page }) => {
  await openApp(page);
  await page.click('#tab-mc');
  await page.locator('#mc-options .btn').first().click();
  await expect(page.getByRole('button', { name: 'Report a problem with this word' })).toBeVisible();
  await page.click('#tab-typing');
  await page.fill('#typing-input', 'zzz');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Report a problem with this word' })).toBeVisible();
});
