// Shared setup for every browser test.
//
// 1. Console guard (automatic): records EVERY console message at every level,
//    uncaught errors, failed requests and HTTP errors, and fails the test on any
//    that isn't allow-listed. A test that expects one calls allow(/pattern/).
// 2. Hidden-focus and CSP monitor: logs a console error (so the guard fails the test)
//    whenever the focused element is inside aria-hidden="true" or inert. Chrome's
//    own "Blocked aria-hidden" warning only appears with DevTools open, so tests
//    can't rely on it.
// 3. The live TTS server is stubbed with a short silent WAV, so tests never
//    depend on it (or load it).
// 4. Vocab images are a local-only extra (public/vocab-images/ is gitignored and
//    hosted separately), so the image list is stubbed as empty: results must not
//    depend on whether those files happen to be on this machine.
// 5. Cloudflare Turnstile (the bot check on "Report a problem") is replaced by a fake
//    that passes at once, and /api/report is never really called: tests that need
//    it route it themselves. So no test ever opens a GitHub issue.
import { test as base, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Messages that are expected everywhere.
const ALLOWED: RegExp[] = [
  // We show our own "Install app" button in Settings instead of Chrome's banner.
  /Banner not shown: beforeinstallpromptevent\.preventDefault\(\) called/,
  // Playwright's own notice when a test blocks the service worker (the default here).
  /^console\.warning: Service Worker registration blocked by Playwright$/,
];

function silentWav(): Buffer {
  const samples = 800;
  const b = Buffer.alloc(44 + samples, 128);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples, 4); b.write('WAVE', 8); b.write('fmt ', 12);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34);
  b.write('data', 36); b.writeUInt32LE(samples, 40);
  return b;
}

function focusMonitor(): void {
  const check = (why: string) => {
    const a = document.activeElement as HTMLElement | null;
    if (!a || a === document.body) return;
    const hidden = a.closest('[aria-hidden="true"], [inert]') as HTMLElement | null;
    if (hidden) {
      const name = (el: HTMLElement) => `<${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.className && typeof el.className === 'string' ? '.' + el.className.split(' ')[0] : ''}>`;
      console.error(`A11Y: focused ${name(a)} is inside aria-hidden/inert ${name(hidden)} (${why})`);
    }
  };
  document.addEventListener('focusin', () => check('focus moved'), true);
  // Anything the Content-Security-Policy in _headers blocks.
  document.addEventListener('securitypolicyviolation', e =>
    console.error(`CSP: blocked ${e.blockedURI || 'inline code'} (${e.effectiveDirective})`));
  new MutationObserver(() => check('aria-hidden/inert changed'))
    .observe(document, { subtree: true, attributes: true, attributeFilter: ['aria-hidden', 'inert'] });
}

type Fixtures = { allowList: RegExp[]; allow: (re: RegExp) => void; consoleGuard: void };

export const test = base.extend<Fixtures>({
  page: async ({ page }, use) => {
    // On the context, not the page: page routes miss requests that go through the service worker.
    const ctx = page.context();
    await ctx.route(/pythonanywhere\.com/i, route =>
      route.fulfill({ status: 200, contentType: 'audio/wav', body: silentWav() }));
    await ctx.route(/challenges\.cloudflare\.com\/turnstile\//, route => route.fulfill({
      status: 200, contentType: 'application/javascript',
      // Like the real one: a token after render, and a fresh one after each reset.
      body: `window.turnstile = (() => { let cb; const pass = () => setTimeout(() => cb && cb('test-token'), 30);
        return { render(el, o) { cb = o.callback; pass(); return 'w1'; }, reset() { pass(); }, remove() {} }; })();`,
    }));
    await ctx.route('**/api/report', route => route.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"not-configured"}' }));
    await ctx.route('**/src/data/vocab-image-manifest.json', route =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '{}' }));
    await page.addInitScript(focusMonitor);
    await use(page);
  },

  allowList: async ({}, use) => { await use([]); },
  allow: async ({ allowList }, use) => { await use(re => { allowList.push(re); }); },

  consoleGuard: [async ({ page, allowList }, use, testInfo) => {
    const problems: string[] = [];
    const allowed = (text: string) => [...ALLOWED, ...allowList].some(re => re.test(text));
    const origin = new URL(testInfo.project.use.baseURL || 'http://127.0.0.1:4173/').origin;

    page.on('console', m => {
      const text = `console.${m.type()}: ${m.text()}`;
      if (!allowed(text)) problems.push(text);
    });
    page.on('pageerror', e => { const t = `pageerror: ${e.message}`; if (!allowed(t)) problems.push(t); });
    page.on('requestfailed', r => {
      const err = r.failure()?.errorText || '';
      if (err.includes('ERR_ABORTED')) return; // superseded media/navigation requests
      const t = `requestfailed: ${r.url()} ${err}`;
      if (!allowed(t)) problems.push(t);
    });
    page.on('response', r => {
      if (r.status() < 400 || !r.url().startsWith(origin)) return;
      const t = `http ${r.status()}: ${r.url()}`;
      if (!allowed(t)) problems.push(t);
    });

    await use();
    expect(problems, 'Unexpected console messages, errors or failed requests').toEqual([]);
  }, { auto: true }],
});

export { expect };

/** Open the app as a returning visitor studying `setId` (skips the welcome dialog). */
export async function openApp(page: Page, opts: { setId?: string; storage?: Record<string, string> } = {}): Promise<void> {
  const storage = { active_set_v1: opts.setId || 'core', ...opts.storage };
  await page.addInitScript(s => {
    if (sessionStorage.getItem('__seeded')) return; // seed once; keep state across reloads
    sessionStorage.setItem('__seeded', '1');
    for (const [k, v] of Object.entries(s)) localStorage.setItem(k, v);
  }, storage);
  await page.goto('/');
  // Startup loads every word list; allow for a busy machine.
  await expect(page.locator('#flash-front .hanzi')).toBeVisible({ timeout: 15_000 });
}

/** On phones, Read / Both / Listen is folded behind a button on the card: open it. */
export async function openPrompt(page: Page): Promise<void> {
  const toggle = page.locator('#prompt-toggle');
  if (await toggle.isVisible()) await toggle.click();
}

export async function reveal(page: Page): Promise<void> {
  await page.click('#btn-show');
  await expect(page.locator('#rate-row')).toBeVisible();
}

/** Run axe (WCAG 2.0/2.1 A and AA) and fail with a readable list of violations. */
export async function expectAccessible(page: Page, where: string): Promise<void> {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  // Each failing element with axe's own reason (for contrast: both colours and the ratio).
  const reason = (s = '') => s.replace(/^Fix (any|all) of the following:\s*/, '').replace(/\s+/g, ' ').trim();
  const summary = violations.map(v =>
    `${v.id} (${v.impact}): ${v.help}\n    ${v.nodes.slice(0, 4).map(n => `${n.target.join(' ')}: ${reason(n.failureSummary)}`).join('\n    ')}`);
  expect(summary, `Accessibility problems on ${where}`).toEqual([]);
}
