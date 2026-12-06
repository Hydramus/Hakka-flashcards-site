# Handoff: `perf-optimisation` branch (for a coding agent)

Written 2026-12-06 by the contributor's coding agent. It's meant to be read before you work on this branch. Your human owns the repo and hasn't followed this work, so anything under "Decisions for the repo owner" is theirs to make, not yours.

## State

- Branch `perf-optimisation` is ahead of `main` by several commits (see `git log main..perf-optimisation`). It is **not merged**.
- **Tests:** `npm test` (typecheck, build, unit and browser tests) passed: 154 passed, 3 runs in a row. The browser suite also passed against a real Cloudflare deployment of the branch: 109 passed, 0 failed.
- **Hosting:** the branch is deployed as a **preview version** of a Cloudflare Worker (`hakka-flashcards-site`) on the contributor's Cloudflare account. Production on that Worker still runs an older version. The site on the owner's existing host (GitHub Pages, if that's still the setup) is unchanged.

## What the branch does (summary of 06b1baa and f673d91)

- **Redesign** (`index.html`, `style.css`, `src/ts/*`):
  - grouped Practice/Words tabs, tap-to-open tips (`tips.ts`), set descriptions (`setinfo.ts`);
  - neutral dark mode (follows the system unless chosen in Settings), learner-facing help;
  - weekly progress chart, streak and accuracy (`progress.ts`, `activity.ts`);
  - rating buttons that show when a word comes back. SRS changes in `srs.ts`: Again = 10 minutes; new words: Hard 0.5 days, Good 1 day, Easy 4 days.
- **Read / Both / Listen** (`study.ts`, `frontHTML()` in `render.ts`):
  - a choice above Flashcards and Quiz (radio inputs styled as segments), shared by both and stored in localStorage `card_prompt_v1`; the default is Read, which is the original text-only front;
  - Both adds a play button to the front and plays the word; Listen shows only a big play button, and the writing appears on reveal;
  - in Listen, a word without a pre-made clip (`hasClip()` in `audio.ts`) shows its writing with a note instead of a silent card;
  - **P** replays the word on desktop; tests are in `tests/e2e/prompt.spec.ts`.
- **Pre-made audio:**
  - `audio/<fnv1a32>.mp3` for 2,644 of 2,779 pronunciations, with `audio/index.json` listing which exist.
  - The site plays the local clip and falls back to the live hkilang TTS server.
  - The filename is the FNV-1a hash of the trimmed pronunciation, identical in `src/ts/cliphash.ts` and `scripts/generate_audio.py`. `tests/unit/cliphash.spec.ts` checks both agree for every word.
  - `scripts/generate_audio.py` fetches only missing clips, one at a time. It records pronunciations the server can't read in `scripts/tts-unreadable.txt`.
- **Offline app:** `sw.js` (shell is network-first with a 4 s timeout; audio is cache-first in `audio-v1`), `manifest.webmanifest`, icons, and "Save all audio" in Settings (`pwa.ts`). Backup and restore include the activity log (`backup.ts`).
- **Hosting files:** `_headers` (CSP; a year-long immutable cache for `/audio/*` except `index.json`; no-cache for `sw.js`), `404.html`, and `wrangler.jsonc` (Workers static assets from `.deploy/`).
- **Report button** ("Report a problem with this word"):
  - UI in `src/ts/report.ts` and `reportconfig.ts`; server code in `functions/api/report.ts`, which checks Turnstile, then opens or comments on a GitHub issue labelled `word report`.
  - Hidden while `TURNSTILE_SITE_KEY` in `src/ts/reportconfig.ts` is empty, apart from localhost, where Cloudflare's test key shows it.
  - **The server code is written as a Pages Function and does not run on the Worker yet.** See open task 1.
- **Accessibility:** focus goes back to the opener before `aria-hidden` and `inert` are set on dialogs; flashcard shortcuts yield to keyboard-focused controls and are off while a dialog is open; AA contrast; accessible names include the visible text.
- **Notes for humans:** `docs/word-list-issues.md` (135 words without audio, with causes) and `docs/report-button-setup.md` (token and Turnstile setup, written for Pages; see open task 1).

## Commands

```bash
npm ci
npm test                      # typecheck + build app.js + all tests
npm run test:e2e              # browser tests only
BASE_URL=https://<preview>.workers.dev/ npm run test:e2e   # against a real deployment
npm run deploy:preview        # needs `npx wrangler login`; uploads a preview version, prints its URL
npx wrangler versions deploy  # makes a version live (changes production; ask your human)
python3 scripts/generate_audio.py [--dry-run] [--retry-unreadable]   # needs ffmpeg
```

- **Linux/WSL without sound libraries:** if Chromium fails with `libasound.so.2`, run `sh scripts/setup-test-libs.sh` once (no sudo), or `sudo npx playwright install-deps chromium`.
- **Local test server:** browser tests serve `.deploy/`, built by `scripts/stage-deploy.mjs`: git-tracked plus untracked-but-not-ignored files, minus tests, source, scripts, docs and config. `scripts/pages-server.mjs` serves it the way Cloudflare does (`_headers`, 404.html, `.html` redirects). A file that's gitignored or excluded therefore fails the tests rather than the live site.

## Gotchas

- **`app.js` is committed** and is what gets deployed; there is no build step on Cloudflare. Run `npm run build` (or `npm test`) before committing TypeScript changes.
- **The console guard is strict.** `tests/fixtures.ts` fails a test on *any* console message at any level, page error, failed request or same-origin HTTP ≥400. A test that expects one calls `allow(/regex/)`. It also logs an error when focus lands inside `aria-hidden` or `inert` content, and on CSP violations. Don't weaken it to make a test pass.
- **Tests never call outside services.** The TTS server, Turnstile and `/api/report` are stubbed in the fixtures, and the vocab image manifest is stubbed as empty. Vocab images are a localhost-only feature, and `public/vocab-images/` is gitignored.
- **Progress keys are `hakka_chars + '|' + lowercase(pronunciation)`** (`storage.ts`). Editing a pronunciation in a CSV resets that word's progress for existing learners.
- **Service worker:** bump `SHELL_CACHE` when `SHELL_FILES` changes. Don't put `index.html` back in the shell list: Cloudflare redirects it to `/`, and an offline navigation can't use a redirected response. A test covers this.
- **`_headers`:** keep its CRLF line endings, and use only trailing `*` patterns. A later `! Header` removes what an earlier rule added (see `/audio/index.json`).
- **Never cache HTML as audio.** `sw.js`, `audio.ts` and `pwa.ts` reject `text/html` answers to clip requests.

## Open tasks (in a sensible order)

1. **Make the report button work on Workers.**
   - Add a Worker entry (`"main"` in `wrangler.jsonc`) that handles `POST /api/report` with the logic in `functions/api/report.ts` and passes everything else to `env.ASSETS.fetch(request)`.
   - Set `assets.binding: "ASSETS"` and `assets.run_worker_first: ["/api/*"]`.
   - Secrets go in with `npx wrangler secret put GITHUB_TOKEN` and `npx wrangler secret put TURNSTILE_SECRET_KEY`.
   - Update `docs/report-button-setup.md` from Pages screens to Workers, and keep `tests/unit/report-function.spec.ts` passing.
   - The button is shown by setting `TURNSTILE_SITE_KEY`. That waits on decision 3.
2. **Audio for the 126 punctuated entries** (all of `flashcards-歇後語謎語.csv` plus `Hakka Vocabulary.csv` line 2292).
   - The TTS server returns 500 for `,` `–` `.` `;`, and the same text without them works.
   - Suggested fix: keep the clip filename hashed from the *displayed* pronunciation (so nothing is renamed), and strip punctuation only from the text sent to TTS, in both `ttsUrl()` in `src/ts/audio.ts` and `tts_url()` in `scripts/generate_audio.py`.
   - Then run the generator with `--retry-unreadable` and commit the new clips.
   - Optional refinement: read each half separately and join them with a short silence, to keep the pause.
3. **The 10 CSV corrections in `docs/word-list-issues.md`** (stray `$`, 3 typos, 3 untoned `ng`). The suggestions have evidence from other entries, but a Hakka speaker must confirm them. Don't apply them unconfirmed.

## Decisions for the repo owner (not the agent)

1. **Merge** `perf-optimisation` into `main`?
2. **Hosting:** move from GitHub Pages to Cloudflare Workers? GitHub Pages ignores `_headers`, so audio is only cached for 10 minutes there and the CSP isn't applied; it also can't run the report endpoint.
   - If yes: decide whose Cloudflare account hosts it, and whether to connect the repo for automatic builds. Cloudflare's GitHub connection only lists repos owned by the signed-in GitHub account, so the owner installs it, or deploys from CI with an API token.
3. **Report button:** create the fine-grained token (Issues: read and write, this repo only) and the `word report` label. See `docs/report-button-setup.md`.
4. **Word fixes:** confirm the spellings in `docs/word-list-issues.md`.
