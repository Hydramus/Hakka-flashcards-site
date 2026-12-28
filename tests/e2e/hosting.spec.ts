// How the host serves the site: the rules in _headers, 404s, redirects.
// Locally this checks scripts/pages-server.mjs (a copy of Cloudflare Pages' behaviour);
// with BASE_URL=<a pages.dev address> it checks the real thing, which is the point.
import { test, expect } from '../fixtures';

test.describe('hosting', () => {
  test.skip(({ isMobile }) => isMobile, 'same answers for every screen size');

  test('every page gets the security headers', async ({ request }) => {
    for (const path of ['/', '/app.js', '/404-check-does-not-exist']) {
      const h = (await request.get(path)).headers();
      expect(h['content-security-policy'], path).toContain("default-src 'self'");
      expect(h['x-frame-options'], path).toBe('DENY');
      expect(h['x-content-type-options'], path).toBe('nosniff');
    }
  });

  // GitHub Pages ignores _headers, so index.html carries the same rules in a <meta> tag.
  // (frame-ancestors only works as a header.)
  test('the page carries the same security rules as _headers', async ({ request }) => {
    const r = await request.get('/');
    const meta = /<meta http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(await r.text())?.[1];
    expect(meta).toBe(r.headers()['content-security-policy'].replace(/;\s*frame-ancestors[^;]*/, ''));
  });

  test('the service worker and the clip list are always rechecked', async ({ request }) => {
    for (const path of ['/sw.js', '/audio/index.json']) {
      const r = await request.get(path);
      expect(r.status(), path).toBe(200);
      expect(r.headers()['cache-control'], path).toMatch(/no-cache/);
      expect(r.headers()['cache-control'], path).not.toMatch(/immutable/);
    }
  });

  test('audio clips are MP3s cached for a year', async ({ request }) => {
    const { clips } = await (await request.get('/audio/index.json')).json();
    expect(clips.length).toBeGreaterThan(2000);
    for (const hash of [clips[0], clips[clips.length - 1]]) {
      const r = await request.get(`/audio/${hash}.mp3`);
      expect(r.status()).toBe(200);
      expect(r.headers()['content-type']).toBe('audio/mpeg');
      expect(r.headers()['cache-control']).toMatch(/max-age=31536000/);
      expect(r.headers()['cache-control']).toMatch(/immutable/);
    }
  });

  test('a missing file is a real 404, not the home page', async ({ request }) => {
    for (const path of ['/audio/00000000.mp3', '/no-such-page', '/Hakka%20Dictionary/missing.csv']) {
      const r = await request.get(path);
      expect(r.status(), path).toBe(404);
      expect(await r.text(), path).toContain("This page isn't here");
    }
  });

  test('the 404 page itself works', async ({ page, allow }) => {
    allow(/http 404: .*\/some\/missing\/page$/);
    allow(/Failed to load resource: the server responded with a status of 404/);
    const res = await page.goto('/some/missing/page');
    expect(res?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: "This page isn't here" })).toBeVisible();
    await page.getByRole('link', { name: 'Go to the flashcards' }).click();
    await expect(page.locator('#flash-front, #welcome-modal[aria-hidden="false"]').first()).toBeVisible();
  });

  test('/index.html redirects to / and the site still loads', async ({ request, page }) => {
    const r = await request.get('/index.html', { maxRedirects: 0 });
    expect(r.status()).toBeGreaterThanOrEqual(300);
    expect(r.status()).toBeLessThan(400);
    expect(new URL(r.headers()['location'], 'http://x').pathname).toBe('/');
    await page.goto('/index.html');
    expect(new URL(page.url()).pathname).toBe('/');
  });

  test('_headers is not published', async ({ request }) => {
    expect((await request.get('/_headers')).status()).toBe(404);
  });

  test('only the site is published: no tests, source, notes or config', async ({ request }) => {
    for (const path of ['/src/ts/main.ts', '/tests/fixtures.ts', '/functions/api/report.ts', '/scripts/generate_audio.py',
      '/docs/word-list-issues.md', '/package.json', '/wrangler.jsonc', '/tsconfig.json', '/.gitignore']) {
      expect((await request.get(path)).status(), path).toBe(404);
    }
  });

  test('every word list in the manifest is published', async ({ request }) => {
    const { sets } = await (await request.get('/Hakka%20Dictionary/manifest.json')).json();
    for (const s of sets) {
      const r = await request.get('/Hakka%20Dictionary/' + encodeURIComponent(s.file));
      expect(r.status(), s.file).toBe(200);
      expect((await r.text()).length, s.file).toBeGreaterThan(100);
    }
  });
});
