// Tests: `npm test` (typecheck + build + all tests), or `npx playwright test <file>`.
//
// Projects:
//   unit     pure logic, no browser (scheduling, activity log, clip names)
//   mobile   390×844 touch phone
//   desktop  1280×860
//
// Where the site comes from:
//   - By default, scripts/stage-deploy.mjs copies exactly what Cloudflare Pages would
//     publish into .deploy/, and scripts/pages-server.mjs serves it the way Pages does
//     (_headers, 404.html, .html redirects) on port 4173.
//   - BASE_URL=https://<branch>.<project>.pages.dev/ npm run test:e2e runs the same
//     tests against a real deployment instead (no local server).
// If Chromium can't start because libasound.so.2 is missing (WSL), either run
// `sudo npx playwright install-deps chromium` once, or `sh scripts/setup-test-libs.sh`,
// which unpacks the library under node_modules/.cache/pw-libs (used below).
import { defineConfig } from '@playwright/test';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

function localLibDir(): string | null {
  const root = join(__dirname, 'node_modules/.cache/pw-libs/usr/lib');
  if (!existsSync(root)) return null;
  const dir = readdirSync(root).map(d => join(root, d)).find(d => existsSync(join(d, 'libasound.so.2')));
  return dir || null;
}
const libDir = localLibDir();
const env = libDir
  ? { ...process.env, LD_LIBRARY_PATH: [libDir, process.env.LD_LIBRARY_PATH].filter(Boolean).join(':') } as Record<string, string>
  : undefined;

const PORT = 4173;
const REMOTE = process.env.BASE_URL;

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list']],
  timeout: 30_000,
  // Waits for things to appear. Generous because a busy machine (all tests in parallel)
  // can take several seconds to load every word list.
  expect: { timeout: 10_000 },
  use: {
    baseURL: REMOTE || `http://127.0.0.1:${PORT}/`,
    serviceWorkers: 'block', // the offline test turns it back on
    trace: 'retain-on-failure',
    launchOptions: env ? { env } : {},
  },
  webServer: REMOTE ? undefined : {
    command: `node scripts/stage-deploy.mjs .deploy && node scripts/pages-server.mjs .deploy ${PORT}`,
    url: `http://127.0.0.1:${PORT}/`,
    reuseExistingServer: false, // always serve a fresh copy of the current files
    stdout: 'ignore',
    stderr: 'pipe', // shows why staging failed (e.g. a file over Pages' limits)
  },
  projects: [
    { name: 'unit', testMatch: /unit\/.*\.spec\.ts/ },
    {
      name: 'mobile',
      testMatch: /e2e\/.*\.spec\.ts/,
      use: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 },
    },
    { name: 'desktop', testMatch: /e2e\/.*\.spec\.ts/, use: { viewport: { width: 1280, height: 860 } } },
  ],
});
